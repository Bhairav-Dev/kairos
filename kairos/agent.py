"""The Kairos agent loop.

Fixes for the failure modes seen in the Strata logs:
- undeclared tool names: the server lists them in `strata_rejected_tool_calls`; the loop tells the model the
  exact valid names (and the closest one the server suggests) and lets it try again;
- stalls: the same call repeated back to back gets a warning, then the run stops as "stalled";
- paths: file tools only work inside the workspace folder;
- a JSONL log of every step, tool call and tool error.
"""

import json
import os
import time
import uuid

from .client import EngineError
from .tools import ToolError

SYSTEM_PROMPT = (
    "You are Kairos, a careful local assistant working inside one workspace folder.\n"
    "You can call these tools and no others: {tools}.\n"
    "Use paths relative to the workspace folder. Never guess a file's contents: read it first.\n"
    "When the task is finished, reply with your final answer and do not call a tool."
)


class RunLog:
    def __init__(self, path):
        self.path = path
        if path:
            os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)

    def write(self, event, **fields):
        if not self.path:
            return
        rec = {"t": round(time.time(), 3), "event": event, **fields}
        with open(self.path, "a", encoding="utf-8") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def _signature(name, arguments):
    try:
        args = json.loads(arguments) if isinstance(arguments, str) else arguments
        canon = json.dumps(args, sort_keys=True, ensure_ascii=False)
    except (ValueError, TypeError):
        canon = str(arguments)
    return f"{name}:{canon}"


class Agent:
    def __init__(self, client, workspace, max_steps=25, stall_limit=3, log_path=None, system_prompt=None):
        self.client = client
        self.workspace = workspace
        self.max_steps = max_steps
        self.stall_limit = stall_limit
        self.log = RunLog(log_path)
        self.system_prompt = (system_prompt or SYSTEM_PROMPT).format(tools=", ".join(workspace.names))

    def _correction(self, rejected, unread):
        valid = ", ".join(self.workspace.names)
        lines = []
        for r in rejected:
            line = f"The tool '{r.get('name')}' does not exist."
            if r.get("closest_declared"):
                line += f" Did you mean '{r['closest_declared']}'?"
            lines.append(line)
        if unread and not rejected:
            lines.append("Your tool call could not be read, so it did not run.")
        lines.append(f"Use exactly one of these tool names: {valid}. Or give your final answer without a tool call.")
        return " ".join(lines)

    def run(self, task):
        specs = self.workspace.specs()
        messages = [{"role": "system", "content": self.system_prompt}, {"role": "user", "content": task}]
        self.log.write("start", task=task, tools=self.workspace.names, workspace=self.workspace.root,
                       max_steps=self.max_steps)
        last_sig, repeats, bad_turns, tool_errors = None, 0, 0, 0

        def finish(status, answer, step, **extra):
            self.log.write("finish", status=status, steps=step, tool_errors=tool_errors, answer=answer, **extra)
            return {"status": status, "answer": answer, "steps": step, "tool_errors": tool_errors,
                    "log_path": self.log.path, **extra}

        for step in range(1, self.max_steps + 1):
            try:
                resp = self.client.chat(messages, specs)
            except EngineError as e:
                return finish("engine_error", str(e), step)
            choice = resp["choices"][0]
            msg = choice["message"]
            calls = msg.get("tool_calls") or []
            rejected = resp.get("strata_rejected_tool_calls") or []
            unread = resp.get("strata_unread_tool_markup")
            self.log.write("model", step=step, finish_reason=choice.get("finish_reason"),
                           content=msg.get("content"), tool_calls=calls, rejected=rejected,
                           unread=bool(unread), usage=resp.get("usage"))

            assistant = {"role": "assistant", "content": msg.get("content") or ""}
            if calls:
                for c in calls:
                    c.setdefault("type", "function")
                    if not c.get("id"):
                        c["id"] = "call_" + uuid.uuid4().hex[:12]
                assistant["tool_calls"] = calls
            messages.append(assistant)       # reasoning_content is left out on purpose: it is not resent

            for c in calls:
                name = c["function"].get("name", "")
                arguments = c["function"].get("arguments", "")
                sig = _signature(name, arguments)
                repeats = repeats + 1 if sig == last_sig else 1
                last_sig = sig
                if repeats >= self.stall_limit:
                    self.log.write("stall", step=step, call=sig, repeats=repeats)
                    return finish("stalled", f"stopped: the same call was made {repeats} times in a row: {sig}", step)
                try:
                    result = self.workspace.run(name, arguments)
                    self.log.write("tool", step=step, name=name, arguments=arguments, ok=True)
                except ToolError as e:
                    tool_errors += 1
                    result = f"ERROR: {e}"
                    self.log.write("tool_error", step=step, name=name, arguments=arguments, error=str(e))
                if repeats == 2:
                    result += ("\n[Kairos: you made this exact call just before and got the same result. "
                               "Do something different or give your final answer.]")
                messages.append({"role": "tool", "tool_call_id": c["id"], "content": result})

            if rejected or (unread and not calls):
                bad_turns += 1
                note = self._correction(rejected, unread)
                self.log.write("correction", step=step, note=note)
                if bad_turns >= self.stall_limit:
                    return finish("stalled", f"stopped: {bad_turns} turns in a row used tools that do not exist", step)
                messages.append({"role": "user", "content": note})
                continue
            bad_turns = 0

            if not calls:
                answer = msg.get("content") or ""
                if choice.get("finish_reason") == "length":
                    return finish("cut_off", answer, step)
                return finish("done", answer, step)

        return finish("max_steps", f"stopped after {self.max_steps} steps without a final answer", self.max_steps)
