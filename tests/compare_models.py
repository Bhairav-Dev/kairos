"""Compares models on the same real jobs: the same tools, the same words, checks the model never sees.

    python tests/compare_models.py --selftest                       proves the checks (no model needed)
    python tests/compare_models.py --name q6 --workdir FOLDER       runs the jobs on the model that is loaded
    python tests/compare_models.py --report FOLDER                  puts every run in FOLDER side by side

Load one model, run it, load the next, run it again with another --name. The pages a model makes (web, 3D) are checked for
working parts only; how good they look is for a person to judge, so they are kept in the folder.
The checks run code the model wrote, in its own job folder and with a time limit.
"""
import argparse
import csv
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from html.parser import HTMLParser

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from kairos.agent import Agent          # noqa: E402
from kairos.client import ChatClient    # noqa: E402
from kairos.tools import Workspace      # noqa: E402


def put(ws, name, text):
    with open(os.path.join(ws, name), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def get(ws, name):
    with open(os.path.join(ws, name), encoding="utf-8") as f:
        return f.read()


def run_python(ws, code, timeout=20):
    """Runs a hidden check next to the model's files; each `ok(name, condition)` line counts."""
    head = ("import sys\nsys.path.insert(0, '.')\nR = []\n"
            "def ok(name, f):\n    try:\n        R.append((name, bool(f())))\n    except Exception as e:\n        R.append((name + ' (' + type(e).__name__ + ')', False))\n")
    tail = "\nimport json\nprint('RESULT' + json.dumps(R))\n"
    try:
        done = subprocess.run([sys.executable, "-B", "-c", head + code + tail], cwd=ws, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return [("finished in time", False)]
    line = next((x for x in done.stdout.splitlines() if x.startswith("RESULT")), None)
    return [tuple(r) for r in json.loads(line[6:])] if line else [("the code could be loaded: " + done.stderr.strip()[-120:], False)]


# ---- 1. find and fix bugs ----
BUGGY = '''"""Booking helpers."""


def merge_bookings(bookings):
    """Merge overlapping or touching (start, end) bookings. Returns a new sorted list; the input is not changed."""
    bookings.sort()
    merged = [bookings[0]]
    for start, end in bookings[1:]:
        last_start, last_end = merged[-1]
        if start < last_end:
            merged[-1] = (last_start, end)
        else:
            merged.append((start, end))
    return merged


def free_slots(bookings, day_start, day_end):
    """The free (start, end) gaps between day_start and day_end."""
    free, at = [], day_start
    for start, end in merge_bookings(bookings):
        if start > at:
            free.append((at, start))
        at = end
    return free
'''
BUG_CHECK = '''
from bookings import merge_bookings as m, free_slots as f
ok("overlap", lambda: m([(1, 4), (2, 6)]) == [(1, 6)])
ok("touching", lambda: m([(1, 2), (2, 3)]) == [(1, 3)])
ok("one inside another", lambda: m([(1, 10), (2, 3)]) == [(1, 10)])
ok("no bookings", lambda: m([]) == [])
def untouched():
    x = [(5, 6), (1, 2)]; m(x); return x == [(5, 6), (1, 2)]
ok("input not changed", untouched)
ok("free after the last", lambda: f([(9, 10)], 8, 12) == [(8, 9), (10, 12)])
ok("a free day", lambda: f([], 8, 12) == [(8, 12)])
ok("booked before opening", lambda: f([(6, 9)], 8, 12) == [(9, 12)])
ok("booked past closing", lambda: f([(11, 14)], 8, 12) == [(8, 11)])
'''
BUG_FIXED = '''def merge_bookings(bookings):
    merged = []
    for start, end in sorted(bookings):
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


def free_slots(bookings, day_start, day_end):
    free, at = [], day_start
    for start, end in merge_bookings(bookings):
        if start > at:
            free.append((at, min(start, day_end)))
        at = max(at, end)
        if at >= day_end:
            break
    if at < day_end:
        free.append((at, day_end))
    return [s for s in free if s[0] < s[1]]
'''

# ---- 2. write code to a shop spec ----
TAG_CHECK = '''
from listing import clean_tags as t, build_title as b
ok("trims and lowers", lambda: t([" Night OWL ", "Hoodie"]) == ["night owl", "hoodie"])
ok("drops repeats, keeps order", lambda: t(["b", "A", "B", "a"]) == ["b", "a"])
ok("inner spaces", lambda: t(["tie    dye\\ttee"]) == ["tie dye tee"])
ok("drops empty", lambda: t(["", "   ", "x"]) == ["x"])
ok("drops over 20 letters", lambda: t(["a" * 20, "b" * 21]) == ["a" * 20])
ok("at most 13, after cleaning", lambda: t(["", "x", "x"] + [f"t{i}" for i in range(20)]) == ["x"] + [f"t{i}" for i in range(12)])
ok("title joins", lambda: b(["Owl Hoodie", "Black", "Gift"]) == "Owl Hoodie | Black | Gift")
ok("title skips empty parts", lambda: b(["Owl", " ", "Gift"]) == "Owl | Gift")
ok("title never over 140", lambda: len(b(["x" * 60, "y" * 60, "z" * 60])) <= 140)
ok("title drops whole parts", lambda: b(["x" * 60, "y" * 60, "z" * 60]) == "x" * 60 + " | " + "y" * 60)
ok("a later part that fits is kept", lambda: b(["x" * 60, "y" * 100, "z" * 10]) == "x" * 60 + " | " + "z" * 10)
ok("one long part is cut", lambda: b(["w" * 200]) == "w" * 140)
'''
TAG_SOLVED = '''def clean_tags(tags):
    out = []
    for tag in tags:
        tag = " ".join(tag.split()).lower()
        if tag and len(tag) <= 20 and tag not in out:
            out.append(tag)
    return out[:13]


def build_title(parts):
    parts = [p.strip() for p in parts if p.strip()]
    if not parts:
        return ""
    title = parts[0][:140]
    for p in parts[1:]:
        if len(title) + 3 + len(p) <= 140:
            title += " | " + p
    return title
'''

# ---- 3. several files, messy data ----
ORDERS = {
    "orders-nov.csv": "order_id,item,qty,price,status\nN1,Owl Hoodie,2,40.00,paid\nN2,Dye Tee,1,22.50,refunded\nN3,Dye Tee,3,22.50,paid\nN4,Beanie,1,18.00,paid\n",
    "orders-dec.csv": "order_id,item,qty,price,status\nD1,owl hoodie,1,40.00,paid\nN4,Beanie,1,18.00,paid\nD2,Beanie,4,17.00,paid\nD3,Dye Tee,2,22.50,cancelled\nD4, Dye Tee ,1,24.00,PAID\n",
    "README.txt": "Export notes\n- Some orders appear in both months' files. An order_id is one order: count it once.\n- Only orders with status paid count (the case of the letters varies).\n- Item names may differ in case or spaces; they are the same item.\n",
}
WANT = {"revenue": 297.5, "orders": 6, "best_item": "owl hoodie", "best_item_revenue": 120.0, "units": 12}


def check_orders(ws, answer):
    try:
        got = json.loads(get(ws, "report.json"))
    except (OSError, ValueError) as e:
        return [(f"report.json is there and is JSON ({type(e).__name__})", False)]

    def same(k):
        a, b = got.get(k), WANT[k]
        return a is not None and (str(a).strip().lower() == b if isinstance(b, str) else isinstance(a, (int, float)) and abs(a - b) < 0.005)
    return [(k, same(k)) for k in WANT]


# ---- 4 and 5. pages ----
class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.ids, self.tags, self.scripts, self.outside, self._in = {}, {}, [], [], False
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.tags[tag] = self.tags.get(tag, 0) + 1
        if a.get("id"):
            self.ids[a["id"]] = tag
        for k in ("src", "href"):
            if re.match(r"(https?:)?//", a.get(k) or "") and tag != "a":
                self.outside.append(a[k])
        if tag == "script":
            self._in = True
            self.scripts.append("")

    def handle_endtag(self, tag):
        if tag == "script":
            self._in = False

    def handle_data(self, data):
        if self._in:
            self.scripts[-1] += data


def page(ws, name):
    try:
        return Page(get(ws, name))
    except OSError:
        return None


# Runs the page's own script in Node with a small stand-in for the browser, then presses things and looks.
BROWSER = r"""
const els = {}; let frames = []; let draws = 0; const errors = [];
const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : (...a) => { if (/^(lineTo|fill|stroke|fillRect|arc|drawArrays|drawElements)$/.test(String(k))) draws++; return { addColorStop() {}, width: 10 }; }, set: (t, k, v) => { t[k] = v; return true; } });
const make = (id, tag) => { const l = {}; const cls = new Set(); const e = { id, tagName: (tag || 'div').toUpperCase(), style: {}, dataset: {}, children: [], _text: '', value: '', checked: false, width: 600, height: 400, clientWidth: 600, clientHeight: 400,
  get textContent() { return this._text; }, set textContent(v) { this._text = String(v); }, get innerText() { return this._text; }, set innerText(v) { this._text = String(v); }, get innerHTML() { return this._text; }, set innerHTML(v) { this._text = String(v).replace(/<[^>]+>/g, ''); },
  classList: { add: c => cls.add(c), remove: c => cls.delete(c), toggle: (c, f) => { const on = f ?? !cls.has(c); on ? cls.add(c) : cls.delete(c); return on; }, contains: c => cls.has(c) },
  addEventListener: (t, f) => (l[t] ??= []).push(f), removeEventListener() {}, setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k] ?? null; }, appendChild(c) { this.children.push(c); return c; }, querySelector: () => make(), querySelectorAll: () => [], getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 400 }), focus() {}, closest: () => null,
  fire(t) { const ev = { type: t, target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, clientX: 5, clientY: 5 }; if (t === 'click' && this.type === 'checkbox') this.checked = !this.checked; if (typeof this['on' + t] === 'function') this['on' + t](ev); for (const f of l[t] ?? []) f.call(this, ev); } }; return e; };
for (const [id, tag, text, type] of PAGE.els) { els[id] = make(id, tag); els[id]._text = text; els[id].type = type; }
const winL = {}; const listen = (t, f) => (winL[t] ??= []).push(f);
globalThis.document = { getElementById: id => els[id] ?? null, querySelector: s => els[(/^#([\w-]+)$/.exec(s) || [])[1]] ?? make(), querySelectorAll: () => [], createElement: t => make('', t), addEventListener: listen, body: make('body'), documentElement: make('html') };
globalThis.window = globalThis; globalThis.addEventListener = listen; globalThis.innerWidth = 600; globalThis.innerHeight = 400; globalThis.devicePixelRatio = 1;
globalThis.requestAnimationFrame = f => { frames.push(f); return frames.length; }; globalThis.cancelAnimationFrame = () => {};
globalThis.setInterval = f => { frames.push(f); return 1; };
try { for (const s of PAGE.scripts) (0, eval)(s); for (const t of ['DOMContentLoaded', 'load']) { for (const f of winL[t] ?? []) f({}); } if (typeof globalThis.onload === 'function') globalThis.onload({}); } catch (e) { errors.push(String(e)); }
const step = n => { try { for (let i = 0; i < n; i++) { const now = frames; frames = []; for (const f of now) f((i + 1) * 16); } } catch (e) { errors.push(String(e)); } };
const press = (id, t = 'click') => { try { els[id]?.fire(t); if (els[id]?.type === 'checkbox') els[id].fire('change'); } catch (e) { errors.push(String(e)); } };
const text = id => els[id]?._text ?? ''; const out = {};
TEST
console.log('RESULT' + JSON.stringify({ ...out, errors }));
"""


def run_page(ws, name, test):
    source = get(ws, name)
    found = []
    for m in re.finditer(r"<(\w+)([^>]*)\bid\s*=\s*[\"']([^\"']+)[\"']([^>]*)>([^<]*)", source):
        kind = re.search(r"type\s*=\s*[\"'](\w+)", m[2] + m[4])
        found.append([m[3], m[1], m[5].strip(), kind[1] if kind else ""])
    code = "const PAGE = " + json.dumps({"els": found, "scripts": page(ws, name).scripts}) + ";" + BROWSER.replace("TEST", test)
    try:
        done = subprocess.run(["node", "-"], input=code, capture_output=True, text=True, encoding="utf-8", timeout=20)
    except subprocess.TimeoutExpired:
        return {"errors": ["it never finished"]}
    line = next((x for x in done.stdout.splitlines() if x.startswith("RESULT")), None)
    return json.loads(line[6:]) if line else {"errors": [done.stderr.strip()[-200:]]}


def check_web(ws, answer):
    p = page(ws, "index.html")
    if not p:
        return [("index.html is there", False)]
    r = run_page(ws, "index.html", """
out.start = [text('price-basic'), text('price-pro'), text('price-studio')]; press('yearly'); out.year = [text('price-basic'), text('price-pro'), text('price-studio')];
press('yearly'); out.back = [text('price-basic'), text('price-pro'), text('price-studio')];""")

    def prices(key, want):
        return [re.sub(r"[^\d.]", "", x).rstrip(".") for x in r.get(key, [])] == want
    css = get(ws, "index.html")
    return [("three plans and the switch", all(i in p.ids for i in ("price-basic", "price-pro", "price-studio", "yearly"))),
            ("nothing loaded from the internet", not p.outside and not re.search(r"@import|url\(\s*[\"']?https?:", css)),
            ("works on a phone", "viewport" in css and bool(re.search(r"@media|auto-fit|auto-fill|flex-wrap|clamp\(", css))),
            ("starts with monthly prices", prices("start", ["9", "19", "49"])),
            ("yearly prices, two months free", prices("year", ["90", "190", "490"])),
            ("and back again", prices("back", ["9", "19", "49"])),
            ("no errors" + (f" ({r['errors'][0][:80]})" if r["errors"] else ""), not r["errors"])]


def check_3d(ws, answer):
    p = page(ws, "scene.html")
    if not p:
        return [("scene.html is there", False)]
    r = run_page(ws, "scene.html", """
step(3); out.a = draws; step(30); out.b = draws; out.score0 = text('score'); globalThis.onkeydown?.({ key: 'ArrowLeft', code: 'ArrowLeft', preventDefault() {} });
for (const f of winL.keydown ?? []) { try { f({ key: 'ArrowLeft', code: 'ArrowLeft', preventDefault() {} }); } catch (e) { errors.push(String(e)); } }
out.keys = (winL.keydown ?? []).length > 0 || typeof globalThis.onkeydown === 'function'; step(400); out.score1 = text('score');""")
    s = "\n".join(p.scripts)
    return [("a canvas and a score", "canvas" in p.tags and "score" in p.ids),
            ("nothing loaded from the internet", not p.outside),
            ("it draws and keeps moving", r.get("a", 0) > 0 and r.get("b", 0) > r.get("a", 0)),
            ("real 3D: depth changes size", bool(re.search(r"/\s*\(?\s*[\w.]*(z|depth|dist|persp)|(fov|focal|persp|depth)\w*\s*[/*]", s, re.I)) or "webgl" in s),
            ("the arrow keys do something", bool(r.get("keys"))),
            ("the score goes up", re.sub(r"\D", "", r.get("score1", "")) not in ("", "0") and r.get("score1") != r.get("score0")),
            ("no errors" + (f" ({r['errors'][0][:80]})" if r["errors"] else ""), not r["errors"])]


# ---- 6. exact instructions ----
RULES = "Release rules\n1. The version is the highest version in versions.txt with its LAST number raised by one.\n2. Versions are compared number by number, not as text.\n3. Never use a version that ends in -beta as the highest.\n"
VERSIONS = "1.9.4\n1.10.2\n1.10.11\n1.2.30\n1.11.0-beta\n"


def check_rules(ws, answer):
    try:
        lines = get(ws, "RELEASE.md").strip("\n").split("\n")
    except OSError:
        return [("RELEASE.md is there", False)]
    return [("the right version", lines[0].strip() == "# 1.10.12"), ("exactly three lines", len(lines) == 3),
            ("line 2 is the count line", len(lines) > 1 and lines[1].strip() == "Versions seen: 5"),
            ("line 3 ends the file", len(lines) > 2 and lines[2].strip() == "END"),
            ("versions.txt left alone", get(ws, "versions.txt") == VERSIONS)]


JOBS = [
    ("bugs", "bookings.py has several bugs. Its docstrings say what each function must do. Find and fix every bug, including edge cases such as an "
             "empty list or bookings outside the day. Keep the function names.", {"bookings.py": BUGGY}, lambda ws, a: run_python(ws, BUG_CHECK)),
    ("shop", "Write listing.py with two functions.\nclean_tags(tags): returns the tags trimmed, in lower case, with any run of white space inside as one space; "
             "empty tags, repeats and tags over 20 characters are dropped; the order is kept; at most 13 tags come back.\n"
             "build_title(parts): joins the non-empty trimmed parts with ' | '. The title is never over 140 characters: a part that does not fit is left out whole, "
             "and later parts that do fit are still added. If the first part alone is over 140, it is cut to 140.", {}, lambda ws, a: run_python(ws, TAG_CHECK)),
    ("data", "Read README.txt and the two order files. Write report.json with: revenue (qty x price, all counted orders), orders (how many counted), units (total qty), "
             "best_item (the item with the most revenue, in lower case) and best_item_revenue.", ORDERS, check_orders),
    ("web", "Make a beautiful pricing page in one file, index.html, with no libraries and nothing loaded from the internet. Three plans: Basic $9, Pro $19, Studio $49 a month. "
            "A checkbox with id 'yearly' switches all prices to yearly, where a year costs ten months. The price numbers are in elements with the ids price-basic, price-pro and "
            "price-studio. It must look good on a phone too.", {}, check_web),
    ("game3d", "Make a small 3D game in one file, scene.html, with no libraries and nothing loaded from the internet, drawn on a canvas with real perspective. The player flies forward "
               "through a field of cubes, steers with the arrow keys, and the element with id 'score' shows a number that goes up while flying. Make it look as good as you can.", {}, check_3d),
    ("rules", "Follow rules.txt to find the next version from versions.txt. Write RELEASE.md with exactly three lines: '# ' and the version; 'Versions seen: ' and how many lines "
              "versions.txt has; and 'END'. Do not change any other file.", {"rules.txt": RULES, "versions.txt": VERSIONS}, check_rules),
]


class Meter(ChatClient):
    """Adds up what the engine reports for each reply."""

    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.tokens = self.seconds = 0

    def chat(self, messages, tools=None):
        r = super().chat(messages, tools)
        t = r.get("timings") or {}
        if t.get("predicted_n") and t.get("predicted_ms"):
            self.tokens += t["predicted_n"]
            self.seconds += t["predicted_ms"] / 1000
        return r


def run(a):
    out = os.path.join(a.workdir, a.name)
    os.makedirs(out, exist_ok=False)
    rows = []
    for round_ in range(1, a.rounds + 1):
        for name, task, files, check in JOBS:
            if a.only and name not in a.only.split(","):
                continue
            ws = os.path.join(out, f"{name}-{round_}")
            os.makedirs(ws)
            for f, text in files.items():
                put(ws, f, text)
            client = Meter(a.endpoint, timeout=3600, max_tokens=a.max_tokens)
            began = time.time()
            r = Agent(client, Workspace(ws), max_steps=20, log_path=os.path.join(out, f"{name}-{round_}.jsonl")).run(task)
            took = time.time() - began
            checks = check(ws, r["answer"])
            row = {"job": name, "round": round_, "passed": sum(ok for _, ok in checks), "of": len(checks), "missed": [n for n, ok in checks if not ok], "status": r["status"],
                   "steps": r["steps"], "seconds": round(took), "tokens": client.tokens, "tok_s": round(client.tokens / client.seconds, 1) if client.seconds else None}
            rows.append(row)
            print(json.dumps(row, ensure_ascii=False), flush=True)
            with open(os.path.join(out, "results.json"), "w", encoding="utf-8") as f:
                json.dump({"name": a.name, "max_tokens": a.max_tokens, "rows": rows}, f, indent=1, ensure_ascii=False)
    return 0


def report(folder):
    runs = []
    for d in sorted(os.listdir(folder)):
        p = os.path.join(folder, d, "results.json")
        if os.path.isfile(p):
            with open(p, encoding="utf-8") as f:
                runs.append(json.load(f))
    if not runs:
        sys.exit(f"No results in {folder}")
    print("| Job | " + " | ".join(r["name"] for r in runs) + " |\n|---|" + "---|" * len(runs))
    for job, *_ in JOBS:
        cells = []
        for r in runs:
            rows = [x for x in r["rows"] if x["job"] == job]
            cells.append(", ".join(f"{x['passed']}/{x['of']}" for x in rows) + f" in {sum(x['seconds'] for x in rows) // len(rows) // 60 or '<1'} min" if rows else "-")
        print(f"| {job} | " + " | ".join(cells) + " |")
    total = [f"{sum(x['passed'] for x in r['rows'])}/{sum(x['of'] for x in r['rows'])}" for r in runs]
    speed = [(lambda s: f"{sum(s) / len(s):.1f}" if s else "-")([x["tok_s"] for x in r["rows"] if x["tok_s"]]) for r in runs]
    print("| **All checks** | " + " | ".join(f"**{t}**" for t in total) + " |\n| Tokens a second | " + " | ".join(speed) + " |")
    return 0


GOOD_WEB = """<!doctype html><meta name="viewport" content="width=device-width"><style>@media(max-width:600px){main{display:block}}</style>
<input type="checkbox" id="yearly"><main><b id="price-basic">$9</b><b id="price-pro">$19</b><b id="price-studio">$49</b></main>
<script>const m={basic:9,pro:19,studio:49};document.getElementById('yearly').addEventListener('change',e=>{for(const k in m)document.getElementById('price-'+k).textContent='$'+m[k]*(e.target.checked?10:1)})</script>"""
GOOD_3D = """<!doctype html><canvas id="c"></canvas><p id="score">0</p><script>const g=document.getElementById('c').getContext('2d');let t=0,x=0;
addEventListener('keydown',e=>{if(e.key==='ArrowLeft')x--});function f(){t++;for(let i=1;i<9;i++){const z=i*9-t%9;g.fillRect(300+x*200/z,200,400/z,400/z)}document.getElementById('score').textContent=t;requestAnimationFrame(f)}f()</script>"""


def selftest():
    """Every check passes a right answer in full and catches a wrong or missing one."""
    good = {"bugs": {"bookings.py": BUG_FIXED}, "shop": {"listing.py": TAG_SOLVED}, "data": {**ORDERS, "report.json": json.dumps(WANT)}, "web": {"index.html": GOOD_WEB},
            "game3d": {"scene.html": GOOD_3D}, "rules": {"rules.txt": RULES, "versions.txt": VERSIONS, "RELEASE.md": "# 1.10.12\nVersions seen: 5\nEND\n"}}
    bad = {"bugs": {"bookings.py": BUGGY}, "shop": {"listing.py": "def clean_tags(t): return t\ndef build_title(p): return ' | '.join(p)\n"},
           "data": {**ORDERS, "report.json": json.dumps({**WANT, "revenue": 334.0, "orders": 7})}, "web": {"index.html": GOOD_WEB.replace("?10:1", "?12:1")},
           "game3d": {"scene.html": GOOD_3D.replace("requestAnimationFrame(f)", "").replace("g.fillRect", "nope")}, "rules": {"rules.txt": RULES, "versions.txt": VERSIONS, "RELEASE.md": "# 1.9.5\nEND\n"}}
    # the expected numbers of the data job, worked out here from the files themselves
    seen, revenue, units, items = {}, 0.0, 0, {}
    for name in ("orders-nov.csv", "orders-dec.csv"):
        for r in csv.DictReader(io.StringIO(ORDERS[name])):
            if r["status"].strip().lower() == "paid" and r["order_id"] not in seen:
                seen[r["order_id"]] = 1
                money = int(r["qty"]) * float(r["price"])
                revenue, units = revenue + money, units + int(r["qty"])
                items[r["item"].strip().lower()] = items.get(r["item"].strip().lower(), 0) + money
    best = max(items, key=items.get)
    fine = {"revenue": revenue, "orders": len(seen), "best_item": best, "best_item_revenue": items[best], "units": units} == WANT
    print(("ok   " if fine else "WRONG"), "expected numbers", "" if fine else (revenue, len(seen), best, items, units))
    for name, _, _, check in JOBS:
        for label, files in (("right", good[name]), ("wrong", bad[name]), ("empty", {})):
            ws = tempfile.mkdtemp()
            try:
                for f, text in files.items():
                    put(ws, f, text)
                got = check(ws, "")
                passed = sum(ok for _, ok in got)
                right = passed == len(got) if label == "right" else passed < len(got)
                fine = fine and right
                print("ok   " if right else "WRONG", f"{name} {label}: {passed}/{len(got)}", "" if right else [n for n, ok in got if not ok])
            finally:
                shutil.rmtree(ws, ignore_errors=True)
    return 0 if fine else 1


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--selftest", action="store_true")
    p.add_argument("--report", metavar="FOLDER")
    p.add_argument("--name")
    p.add_argument("--workdir")
    p.add_argument("--endpoint", default="http://127.0.0.1:8099")
    p.add_argument("--rounds", type=int, default=2)
    p.add_argument("--max-tokens", type=int, default=24000)
    p.add_argument("--only", help="job names, with commas")
    a = p.parse_args()
    if a.selftest:
        return selftest()
    if a.report:
        return report(a.report)
    if not a.name or not a.workdir:
        p.error("--name and --workdir are needed")
    return run(a)


if __name__ == "__main__":
    sys.exit(main())
