#!/usr/bin/env python3
"""Poll a pull request's check-runs until all complete; print summary. Read-only.

Environment overrides:
  GH_REPO    full repo slug (default: tech360-bd/ALAMINN)
  PR_NUMBER  pull request number (default: 110)
  GH_TOKEN   GitHub token (required)
  MAX_WAIT_S overall polling deadline in seconds (default: 420)
"""
import json
import os
import sys
import time
import urllib.request

REPO = os.environ.get("GH_REPO", "tech360-bd/ALAMINN")
PR = int(os.environ.get("PR_NUMBER", "110"))
TOKEN = os.environ["GH_TOKEN"]
MAX_WAIT_S = int(os.environ.get("MAX_WAIT_S", "420"))


def fetch(url):
    req = urllib.request.Request(url, headers={
        "Authorization": f"Bearer {TOKEN}",
        "Accept": "application/vnd.github+json",
        "User-Agent": "ci-poll",
    })
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


deadline = time.time() + MAX_WAIT_S
while True:
    head_sha = fetch(f"https://api.github.com/repos/{REPO}/pulls/{PR}")["head"]["sha"]
    runs = fetch(f"https://api.github.com/repos/{REPO}/commits/{head_sha}/check-runs").get("check_runs", [])
    pending = [r["name"] for r in runs if r["status"] != "completed"]
    done = [(r["name"], r.get("conclusion") or "none") for r in runs if r["status"] == "completed"]
    print(f"[poll {time.strftime('%H:%M:%S')}] pending={len(pending)}", flush=True)
    for name, conclusion in done:
        print(f"  DONE: {name} => {conclusion}", flush=True)
    if pending:
        print("  WAITING:", ", ".join(p[:45] for p in pending), flush=True)
    if not pending:
        fails = [n for n, c in done if c not in ("success", "skipped", "neutral")]
        print("ALL_COMPLETED failures=" + (",".join(fails) if fails else "none"), flush=True)
        sys.exit(0)
    if time.time() > deadline:
        print("TIMEOUT_STILL_PENDING", flush=True)
        sys.exit(1)
    time.sleep(45)
