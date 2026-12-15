"""Command line: python -m kairos "task" --workspace <folder> [--endpoint http://127.0.0.1:8099]"""

import argparse
import os
import sys
import time

from .agent import Agent
from .client import ChatClient
from .tools import Workspace


def main(argv=None):
    p = argparse.ArgumentParser(prog="kairos", description="Run one task with the Kairos agent loop.")
    p.add_argument("task", help="what the agent should do")
    p.add_argument("--workspace", required=True, help="folder the agent may read and write")
    p.add_argument("--endpoint", default="http://127.0.0.1:8099", help="engine server address")
    p.add_argument("--max-steps", type=int, default=25)
    p.add_argument("--max-tokens", type=int, default=4096, help="token cap for each model reply")
    p.add_argument("--timeout", type=int, default=900, help="seconds to wait for one model reply")
    p.add_argument("--log", default=None, help="JSONL log file (default: logs/kairos-<time>.jsonl)")
    a = p.parse_args(argv)

    log = a.log or os.path.join("logs", time.strftime("kairos-%Y%m%d-%H%M%S.jsonl"))
    agent = Agent(ChatClient(a.endpoint, timeout=a.timeout, max_tokens=a.max_tokens),
                  Workspace(a.workspace), max_steps=a.max_steps, log_path=log)
    result = agent.run(a.task)
    print(f"[kairos] status={result['status']} steps={result['steps']} "
          f"tool_errors={result['tool_errors']} log={result['log_path']}", file=sys.stderr)
    print(result["answer"])
    return 0 if result["status"] == "done" else 1


if __name__ == "__main__":
    sys.exit(main())
