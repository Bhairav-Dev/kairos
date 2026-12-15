"""A fake engine server for trying the Kairos window without loading a model.

    python tests/fake_engine.py [--port 8099]

It answers /health and plays one scripted run on /v1/chat/completions, then starts the
script again. The script shows every kind of event: a thinking block, a tool call, an
undeclared tool name, a tool error, a written HTML file and a final answer.
Nothing here is the real model.
"""

import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PAGE = """<!doctype html><html><body style="font-family:sans-serif;padding:24px">
<h1>Hello from the fake engine</h1><p>This HTML file was written by a scripted run.</p>
<button onclick="this.textContent='Scripts run in the sandbox'">Click me</button></body></html>"""


def reply(content=None, calls=None, reasoning=None, **top):
    msg = {"role": "assistant", "content": content}
    if reasoning:
        msg["reasoning_content"] = reasoning
    if calls:
        msg["tool_calls"] = [{"id": f"call_{i}", "type": "function",
                              "function": {"name": n, "arguments": json.dumps(a)}} for i, (n, a) in enumerate(calls)]
    out = {"id": "fake", "object": "chat.completion", "model": "fake-engine",
           "choices": [{"index": 0, "message": msg, "finish_reason": "tool_calls" if calls else "stop"}],
           "usage": {"prompt_tokens": 100, "completion_tokens": 42, "total_tokens": 142}}
    out.update(top)
    return out


SCRIPT = [
    reply(calls=[("list_dir", {"path": "."})], reasoning="The user wants a page. First I should see what is in the folder."),
    reply("<tool_call>{\"name\": \"browser_take_screenshot\"}</tool_call>",
          strata_rejected_tool_calls=[{"name": "browser_take_screenshot", "reason": "undeclared",
                                       "closest_declared": "read_file"}]),
    reply(calls=[("read_file", {"path": "../outside.txt"})]),
    reply(calls=[("write_file", {"path": "hello.html", "content": PAGE})]),
    reply("I wrote hello.html. (This whole run is scripted by tests/fake_engine.py.)"),
]


class Handler(BaseHTTPRequestHandler):
    step = 0

    def _send(self, data, code=200):
        raw = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/health":
            self._send({"status": "ok", "model": "fake-engine", "max_context": 32768, "loaded": True})
        else:
            self._send({"error": "not found"}, 404)

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        data = SCRIPT[Handler.step % len(SCRIPT)]
        Handler.step += 1
        self._send(data)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=8099)
    a = p.parse_args()
    print(f"fake engine on http://127.0.0.1:{a.port} (scripted, no model)", flush=True)
    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()
