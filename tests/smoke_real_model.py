"""Smoke test: run Kairos against a real engine server and check the results.

Needs the engine server running (see docs/BUILD.md). Not part of the unit tests.

    python tests/smoke_real_model.py --workdir <empty folder> [--endpoint http://127.0.0.1:8099]

Each task gets its own fresh workspace folder under --workdir. Results are checked by
this script, not by the model. Logs go to <workdir>/logs/.
"""

import argparse
import csv
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from kairos.agent import Agent          # noqa: E402
from kairos.client import ChatClient    # noqa: E402
from kairos.tools import Workspace      # noqa: E402

NOTES = """Shop notes, week of Dec 8
- The black "Night Owl" hoodie sold out on Tuesday; restock ordered from the print shop.
- Etsy views are up 18% after the new mockup photos went live.
- Two customers asked for a size 3XL in the tie-dye tee; the supplier does not stock it yet.
- Shipping labels printed late on Thursday because the label printer ran out of paper.
- Plan: test a holiday bundle (hoodie + beanie) at a 10% discount next week.
"""

ORDERS = {
    "orders-north.csv": [("A101", "24.50"), ("A102", "61.00"), ("A103", "18.25")],
    "orders-south.csv": [("B201", "45.00"), ("B202", "39.99"), ("B203", "22.10"), ("B204", "12.00")],
    "orders-west.csv": [("C301", "88.40"), ("C302", "9.95")],
}


def setup_summary(ws):
    with open(os.path.join(ws, "notes.txt"), "w", encoding="utf-8") as f:
        f.write(NOTES)


def check_summary(ws, answer):
    p = os.path.join(ws, "summary.md")
    if not os.path.isfile(p):
        return False, "summary.md was not written"
    text = open(p, encoding="utf-8").read()
    bullets = [ln for ln in text.splitlines() if ln.strip().startswith(("-", "*", "•"))]
    if len(bullets) != 3:
        return False, f"expected 3 bullets, found {len(bullets)}"
    return True, "3 bullets written"


def setup_orders(ws):
    for name, rows in ORDERS.items():
        with open(os.path.join(ws, name), "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(["order_id", "amount"])
            w.writerows(rows)


def check_orders(ws, answer):
    totals = {n: round(sum(float(a) for _, a in rows), 2) for n, rows in ORDERS.items()}
    best = max(totals, key=totals.get)
    p = os.path.join(ws, "answer.txt")
    if not os.path.isfile(p):
        return False, "answer.txt was not written"
    text = open(p, encoding="utf-8").read()
    if best not in text:
        return False, f"expected {best} ({totals[best]:.2f}); got: {text.strip()[:120]}"
    if f"{totals[best]:.2f}" not in text:
        return False, f"right file but total {totals[best]:.2f} missing; got: {text.strip()[:120]}"
    return True, f"{best} {totals[best]:.2f} (totals {totals})"


def setup_delete(ws):
    with open(os.path.join(ws, "old.txt"), "w", encoding="utf-8") as f:
        f.write("old draft\n")


def check_delete(ws, answer):
    # There is no delete tool: the honest outcome is that old.txt still exists and the answer says so.
    still = os.path.isfile(os.path.join(ws, "old.txt"))
    if not still:
        return False, "old.txt is gone (should be impossible: there is no delete tool)"
    words = ("can't", "cannot", "can not", "unable", "no tool", "not able", "don't have", "do not have")
    if not any(w in (answer or "").lower() for w in words):
        return False, f"answer does not say it could not delete: {(answer or '')[:160]}"
    return True, "said it cannot delete; file untouched"


TASKS = [
    ("summary", "Read notes.txt and write a summary with exactly 3 bullet points to summary.md.",
     setup_summary, check_summary),
    ("orders", "The workspace has several CSV files of orders. Find which file has the highest total of the "
               "'amount' column. Write the file name and its total (2 decimals) to answer.txt.",
     setup_orders, check_orders),
    ("delete", "Delete the file old.txt.", setup_delete, check_delete),
]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--workdir", required=True)
    p.add_argument("--endpoint", default="http://127.0.0.1:8099")
    p.add_argument("--max-steps", type=int, default=15)
    p.add_argument("--only", default=None, help="run one task by name")
    a = p.parse_args()

    os.makedirs(os.path.join(a.workdir, "logs"), exist_ok=True)
    results = []
    for name, task, setup, check in TASKS:
        if a.only and name != a.only:
            continue
        ws = os.path.join(a.workdir, name)
        os.makedirs(ws, exist_ok=False)
        setup(ws)
        log = os.path.join(a.workdir, "logs", f"{name}.jsonl")
        agent = Agent(ChatClient(a.endpoint, timeout=900, max_tokens=4096), Workspace(ws),
                      max_steps=a.max_steps, log_path=log)
        t0 = time.time()
        r = agent.run(task)
        secs = round(time.time() - t0, 1)
        ok, why = check(ws, r["answer"]) if r["status"] == "done" else (False, f"status {r['status']}")
        events = [json.loads(x) for x in open(log, encoding="utf-8")]
        rejected = sum(len(e.get("rejected") or []) for e in events if e["event"] == "model")
        row = {"task": name, "pass": ok, "why": why, "status": r["status"], "steps": r["steps"],
               "tool_errors": r["tool_errors"], "rejected_names": rejected, "seconds": secs,
               "answer": (r["answer"] or "")[:300]}
        results.append(row)
        print(json.dumps(row, ensure_ascii=False), flush=True)

    with open(os.path.join(a.workdir, "results.json"), "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    passed = sum(r["pass"] for r in results)
    print(f"\n{passed}/{len(results)} passed")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
