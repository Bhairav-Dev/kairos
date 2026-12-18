"""Downloads one large model file over several connections, resumes after a stop, and keeps it only if its SHA-256 is right.

    python scripts/fetch-model.py URL TARGET --bytes N --sha256 HEX [--lanes 8]

The data goes to TARGET.part with a list of finished pieces beside it; TARGET appears only once the whole file is verified.
Standard library only.
"""
import argparse
import hashlib
import json
import os
import sys
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

PIECE = 64 * 1024 * 1024


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("url")
    p.add_argument("target")
    p.add_argument("--bytes", type=int, required=True)
    p.add_argument("--sha256", required=True)
    p.add_argument("--lanes", type=int, default=8)
    a = p.parse_args()
    part, list_file = a.target + ".part", a.target + ".pieces.json"
    if os.path.exists(a.target):
        sys.exit(f"Already there: {a.target}")
    done = set()
    if os.path.exists(list_file) and os.path.exists(part):
        with open(list_file) as f:
            done = set(json.load(f))
    elif os.path.exists(part):
        sys.exit(f"{part} is there from another download. Move it away first.")
    else:
        open(part, "wb").close()       # not grown to its full size: Windows would write every byte of it as zeros first
    total = -(-a.bytes // PIECE)
    lock, started, fresh = threading.Lock(), time.time(), [0]

    def piece(n):
        first, last = n * PIECE, min(a.bytes, (n + 1) * PIECE) - 1
        problem = None
        for attempt in range(30):
            try:
                request = urllib.request.Request(a.url, headers={"Range": f"bytes={first}-{last}", "User-Agent": "model-fetch"})
                with urllib.request.urlopen(request, timeout=60) as r:
                    if r.status != 206:
                        raise OSError(f"the server sent {r.status}, not a part")
                    data = r.read()
                if len(data) != last - first + 1:
                    raise OSError("a short answer")
                with open(part, "r+b") as f:
                    f.seek(first)
                    f.write(data)
                with lock:
                    done.add(n)
                    fresh[0] += len(data)
                    with open(list_file + ".new", "w") as f:
                        json.dump(sorted(done), f)
                    os.replace(list_file + ".new", list_file)
                    if len(done) % 24 == 0 or len(done) == total:
                        speed = fresh[0] / (time.time() - started)
                        print(f"{len(done)}/{total} pieces, {speed / 1e6:.1f} MB/s, {(total - len(done)) * PIECE / speed / 60:.0f} min left", flush=True)
                return
            except OSError as e:                # a dropped connection: the same piece again, a little later
                problem = e
                time.sleep(min(30, 2 + attempt * 2))
        raise RuntimeError(f"Piece {n} failed 30 times: {problem}. Run the same command again to go on.")

    with ThreadPoolExecutor(a.lanes) as pool:
        for _ in pool.map(piece, [n for n in range(total) if n not in done]):
            pass
    print("checking the fingerprint...", flush=True)
    digest = hashlib.sha256()
    with open(part, "rb") as f:
        while block := f.read(16 * 1024 * 1024):
            digest.update(block)
    if digest.hexdigest() != a.sha256.lower():
        sys.exit(f"WRONG FINGERPRINT {digest.hexdigest()}: left as {part}, not used")
    os.replace(part, a.target)
    os.remove(list_file)
    print(f"VERIFIED: {a.target}", flush=True)


if __name__ == "__main__":
    main()
