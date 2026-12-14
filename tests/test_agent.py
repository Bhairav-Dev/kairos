"""Tests for the Kairos agent loop against a fake engine server (no model needed).

Run from the repo root:  python -m unittest discover -s tests -v
"""

import json
import os
import shutil
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from kairos.agent import Agent
from kairos.client import ChatClient
from kairos.tools import Workspace


def reply(content=None, calls=None, finish=None, **top):
    msg = {"role": "assistant", "content": content}
    if calls:
        msg["tool_calls"] = [
            {"id": f"call_{i}", "type": "function",
             "function": {"name": n, "arguments": a if isinstance(a, str) else json.dumps(a)}}
            for i, (n, a) in enumerate(calls)]
    out = {"id": "x", "object": "chat.completion", "model": "fake",
           "choices": [{"index": 0, "message": msg, "finish_reason": finish or ("tool_calls" if calls else "stop")}],
           "usage": {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}}
    out.update(top)
    return out


class FakeEngine:
    """Serves scripted chat completions in order and records every request body."""

    def __init__(self, script):
        self.script = list(script)
        self.requests = []
        engine = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                engine.requests.append(body)
                data = engine.script.pop(0) if engine.script else reply("script ran out")
                raw = json.dumps(data).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.endpoint = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class AgentTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.ws_dir = os.path.join(self.tmp, "ws")
        os.makedirs(self.ws_dir)
        self.log = os.path.join(self.tmp, "run.jsonl")
        self.engine = None

    def tearDown(self):
        if self.engine:
            self.engine.close()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def run_agent(self, script, task="do it", **kw):
        self.engine = FakeEngine(script)
        agent = Agent(ChatClient(self.engine.endpoint, timeout=10), Workspace(self.ws_dir),
                      log_path=self.log, **kw)
        return agent.run(task)

    def log_events(self):
        with open(self.log, encoding="utf-8") as f:
            return [json.loads(line) for line in f]

    def test_writes_file_then_answers(self):
        r = self.run_agent([
            reply(calls=[("write_file", {"path": "notes/a.txt", "content": "hello"})]),
            reply("Done: wrote notes/a.txt"),
        ])
        self.assertEqual(r["status"], "done")
        self.assertEqual(r["answer"], "Done: wrote notes/a.txt")
        with open(os.path.join(self.ws_dir, "notes", "a.txt"), encoding="utf-8") as f:
            self.assertEqual(f.read(), "hello")
        # the tools were declared, and the tool result went back with the matching id
        self.assertEqual([t["function"]["name"] for t in self.engine.requests[0]["tools"]],
                         ["list_dir", "read_file", "write_file"])
        tool_msg = self.engine.requests[1]["messages"][-1]
        self.assertEqual(tool_msg["role"], "tool")
        self.assertEqual(tool_msg["tool_call_id"], "call_0")

    def test_undeclared_tool_name_gets_exact_names_back(self):
        r = self.run_agent([
            reply('<tool_call>{"name": "mcp__strata-visual-browser__browser_take_screenshot"}</tool_call>',
                  strata_rejected_tool_calls=[{"name": "mcp__strata-visual-browser__browser_take_screenshot",
                                               "reason": "undeclared", "closest_declared": "read_file"}]),
            reply("ok, answering without that tool"),
        ])
        self.assertEqual(r["status"], "done")
        note = self.engine.requests[1]["messages"][-1]
        self.assertEqual(note["role"], "user")
        self.assertIn("does not exist", note["content"])
        self.assertIn("mcp__strata-visual-browser__browser_take_screenshot", note["content"])
        self.assertIn("Did you mean 'read_file'", note["content"])
        self.assertIn("list_dir, read_file, write_file", note["content"])

    def test_repeated_undeclared_names_stop_the_run(self):
        bad = reply("x", strata_rejected_tool_calls=[{"name": "nope", "reason": "undeclared"}])
        r = self.run_agent([bad, bad, bad, reply("never reached")])
        self.assertEqual(r["status"], "stalled")
        self.assertEqual(len(self.engine.requests), 3)

    def test_unreadable_tool_markup_is_reported(self):
        r = self.run_agent([
            reply("<tool_call>{broken", strata_unread_tool_markup=True),
            reply("final"),
        ])
        self.assertEqual(r["status"], "done")
        self.assertIn("could not be read", self.engine.requests[1]["messages"][-1]["content"])

    def test_paths_outside_workspace_are_blocked(self):
        outside = os.path.join(self.tmp, "evil.txt")
        r = self.run_agent([
            reply(calls=[("write_file", {"path": "../evil.txt", "content": "x"})]),
            reply(calls=[("read_file", {"path": outside})]),
            reply("gave up"),
        ])
        self.assertEqual(r["status"], "done")
        self.assertFalse(os.path.exists(outside))
        self.assertEqual(r["tool_errors"], 2)
        msgs = self.engine.requests[2]["messages"]
        self.assertIn("ERROR: path is outside the workspace", msgs[3]["content"])
        self.assertIn("ERROR: use a path relative to the workspace", msgs[5]["content"])
        errors = [e for e in self.log_events() if e["event"] == "tool_error"]
        self.assertEqual(len(errors), 2)

    def test_bad_json_arguments_return_an_error(self):
        r = self.run_agent([reply(calls=[("read_file", "{not json")]), reply("final")])
        self.assertEqual(r["tool_errors"], 1)
        self.assertIn("not valid JSON", self.engine.requests[1]["messages"][-1]["content"])

    def test_identical_calls_warn_then_stop(self):
        with open(os.path.join(self.ws_dir, "a.txt"), "w") as f:
            f.write("A")
        same = reply(calls=[("read_file", {"path": "a.txt"})])
        r = self.run_agent([same, same, same, reply("never reached")])
        self.assertEqual(r["status"], "stalled")
        second_result = self.engine.requests[2]["messages"][-1]["content"]
        self.assertIn("you made this exact call just before", second_result)
        self.assertTrue(any(e["event"] == "stall" for e in self.log_events()))

    def test_max_steps(self):
        script = [reply(calls=[("list_dir", {"path": "."})]), reply(calls=[("list_dir", {})])] * 5
        r = self.run_agent(script, max_steps=4)
        self.assertEqual(r["status"], "max_steps")
        self.assertEqual(len(self.engine.requests), 4)

    def test_cut_off_reply_is_not_reported_as_done(self):
        r = self.run_agent([reply("partial answ", finish="length")])
        self.assertEqual(r["status"], "cut_off")

    def test_engine_down(self):
        agent = Agent(ChatClient("http://127.0.0.1:1", timeout=3), Workspace(self.ws_dir), log_path=self.log)
        r = agent.run("hi")
        self.assertEqual(r["status"], "engine_error")
        self.assertIn("could not reach the engine", r["answer"])

    def test_reasoning_is_not_resent(self):
        first = reply(calls=[("list_dir", {})])
        first["choices"][0]["message"]["reasoning_content"] = "long private thinking"
        self.run_agent([first, reply("final")])
        sent = json.dumps(self.engine.requests[1]["messages"])
        self.assertNotIn("long private thinking", sent)


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.ws = Workspace(self.tmp, max_read_bytes=10)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_list_and_read_truncation(self):
        self.ws.run("write_file", {"path": "sub/b.txt", "content": "0123456789ABCDEF"})
        self.assertEqual(self.ws.run("list_dir", {"path": "."}), "sub/")
        out = self.ws.run("read_file", '{"path": "sub/b.txt"}')
        self.assertTrue(out.startswith("0123456789"))
        self.assertIn("truncated", out)

    def test_unknown_tool(self):
        from kairos.tools import ToolError
        with self.assertRaises(ToolError) as cm:
            self.ws.run("delete_file", {"path": "x"})
        self.assertIn("Valid tools: list_dir, read_file, write_file", str(cm.exception))


if __name__ == "__main__":
    unittest.main()
