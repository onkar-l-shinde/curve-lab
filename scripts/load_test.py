"""Exercise every calculation against a running server and report failures, slow health checks and memory.

python scripts/load_test.py URL [visitors] [container]
"""
import json
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

URL, VISITORS = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 1
BOX = sys.argv[3] if len(sys.argv) > 3 else None
bad, health, slow, stop = [], [], {}, threading.Event()


def call(path, body=None, timeout=100):
    t = time.time()
    req = urllib.request.Request(URL + path, json.dumps(body).encode() if body is not None else None, {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            code, data = r.status, r.read()
    except urllib.error.HTTPError as e:
        code, data = e.code, b""
    except Exception as e:
        code, data = type(e).__name__, b""
    took = time.time() - t
    if code != 200:
        bad.append((path, code, round(took, 1)))
    if path != "/api/health":
        slow[path] = max(slow.get(path, 0), took)
    return data, took


def memory():
    if BOX:
        r = subprocess.run(["docker", "exec", BOX, "cat", "/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory.peak"], capture_output=True, text=True)
        return " / ".join(f"{int(x) >> 20} MB" for x in r.stdout.split()) or "container is down"
    return ""


def watch():
    while not stop.is_set():
        health.append(call("/api/health", timeout=30)[1])
        time.sleep(1)


demos = {d["key"]: d["holdings"] for d in json.loads(call("/api/demos")[0])}


def visitor(n):
    h = {"holdings": demos[list(demos)[n % len(demos)]]}
    value = json.loads(call("/api/portfolio", h)[0] or b'{"value":100000}')["value"]
    steps = [("/api/reverse", {**h, "target_loss": round(value * (.03 + .01 * n))}), ("/api/replay", {**h, "start": "2022-03-16", "end": "2022-10-24"}),
             ("/api/factor-risk", {**h, "z": [1, -2, 0]}), ("/api/simulate", {"start": f"20{10 + n}-01-04", "end": "2024-12-31", "strategy": "ladder"}),
             ("/api/early-withdrawal", {"amount": 100000 + n, "plan_years": 5, "exit_years": 1, "need": 50000}),
             ("/api/optimise", {**h, "objective": "match_duration", "target_duration": 1.5}), ("/api/report.pdf", {**h, "target_loss": round(value * .03)}),
             ("/api/pca", None), ("/api/download/par-yields.csv", None), ("/api/validation", None)]
    for p, b in steps:
        call(p, b)
        if n == 0:
            print(f"{p:32} memory now / peak: {memory()}", flush=True)


threading.Thread(target=watch, daemon=True).start()
print("start", memory(), flush=True)
ts = [threading.Thread(target=visitor, args=(i,)) for i in range(VISITORS)]
[t.start() for t in ts]
[t.join() for t in ts]
stop.set()
print("end", memory())
print("slowest:", {k: round(v, 1) for k, v in sorted(slow.items(), key=lambda x: -x[1])[:5]})
print(f"health checks: {len(health)}, slowest {max(health):.1f}s, over 5s: {sum(x > 5 for x in health)}")
print("failures:", bad or "none")
sys.exit(bool(bad))
