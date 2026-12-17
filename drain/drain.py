#!/usr/bin/env python3
"""Reset-aware "drain first" controller for CLIProxyAPI Claude accounts.

Every run it reads each account's Anthropic rate-limit windows from the proxy
management API and ranks usable accounts earliest-deadline-first: the account
whose 7d window resets soonest is used first, because its remaining weekly budget
is lost at the reset if unused. An account with less than LOW_5H of its 5h budget
left stays usable but ranks below every account with a healthy 5h window (still
ordered by soonest 7d reset among themselves). Accounts at/above SAFETY on either
window, cooling down or rate limited are parked. Ties break by email, so the order
is stable minute to minute. The ranking is written into each credential's
`priority` field (larger = preferred). Pair with `routing.strategy: fill-first`.

Usage:
  drain.py --dry-run     print the ranking, change nothing
  drain.py               apply priorities (only when they change)
"""
import argparse
import json
import subprocess
import sys
import time
import os
import hashlib
import urllib.error
import urllib.request

BASE = "http://127.0.0.1:8317"
KEYCHAIN = ("cliproxy", "cliproxy-management-key")
STATE = "/opt/homebrew/etc/cliproxyapi-drain/state.json"  # last-known limit readings per account
# Written after the proxy rejects the management key (401) or bans this IP (403).
# The proxy bans an IP after repeated bad keys, and the ban also locks out the
# dashboard, so while this file names the current key we make no requests at all.
# Updating the key in Keychain changes its fingerprint and clears the lock.
AUTH_LOCK = "/opt/homebrew/etc/cliproxyapi-drain/auth-failed.json"
SAFETY = 0.95          # treat a window at/above this utilization as exhausted
LOW_5H = 0.20          # start de-ranking when less than this much 5h budget is left
TOP_PRIORITY = 100
STEP = 10
SIG = "Anthropic-Ratelimit-Unified-"
PROBE_EVERY = 300      # seconds; re-check an account's limits this often when the proxy has no live reading
USAGE_URL = "https://api.anthropic.com/api/oauth/usage"
USAGE_HEADERS = {
    "User-Agent": "claude-cli/2.1.280 (external, cli)",
    "Authorization": "Bearer $TOKEN$",  # the proxy substitutes the account's own OAuth token
    "anthropic-beta": "oauth-2025-04-20",
    "Accept": "application/json",
}


def key():
    acct, svc = KEYCHAIN
    return subprocess.check_output(
        ["security", "find-generic-password", "-a", acct, "-s", svc, "-w"], text=True
    ).strip()


class AuthFailed(Exception):
    pass


def fingerprint(k):
    return hashlib.sha256(k.encode()).hexdigest()[:16]


def auth_locked(k):
    """Return the lock record if the current key already failed, else None.
    A stale lock (the key has changed since) is removed."""
    try:
        lock = json.load(open(AUTH_LOCK))
    except Exception:
        return None
    if lock.get("key_fp") == fingerprint(k):
        return lock
    os.remove(AUTH_LOCK)
    print(f"{time.strftime('%Y-%m-%d %H:%M:%S')}  management key changed, auth lock cleared", flush=True)
    return None


def lock_auth(k, err):
    rec = {"key_fp": fingerprint(k), "code": err.code, "at": time.strftime("%Y-%m-%d %H:%M:%S"),
           "detail": err.read().decode(errors="replace")[:300]}
    with open(AUTH_LOCK, "w") as fh:
        json.dump(rec, fh, indent=1)
    print(f"{rec['at']}  management API returned HTTP {err.code} ({rec['detail'].strip()}); "
          f"no more requests until the Keychain key changes. Fix: security add-generic-password -U "
          f"-a {KEYCHAIN[0]} -s {KEYCHAIN[1]} -w '<key>'", file=sys.stderr, flush=True)


def api(method, path, body=None, k=None):
    req = urllib.request.Request(BASE + path, method=method)
    req.add_header("Authorization", "Bearer " + k)
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, data=data, timeout=15) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            lock_auth(k, e)
            raise AuthFailed() from None
        raise


def iso_to_epoch(s):
    from datetime import datetime
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def probe(f, k):
    """Ask Anthropic for this account's current 5h/7d usage, through the proxy's
    api-call helper (it injects the account token). Costs no model tokens.
    Returns signals in the same shape the proxy reports after a real request."""
    idx = f.get("auth_index")
    if not idx:
        return None
    r = api("POST", "/v0/management/api-call",
            {"authIndex": idx, "method": "GET", "url": USAGE_URL, "header": USAGE_HEADERS}, k=k)
    if int(r.get("status_code") or 0) != 200:
        return None
    body = r.get("body")
    u = json.loads(body) if isinstance(body, str) else (body or {})
    sig, limited = {}, False
    for name, key_ in (("5h", "five_hour"), ("7d", "seven_day")):
        w = u.get(key_) or {}
        if w.get("utilization") is None or not w.get("resets_at"):
            continue
        util = float(w.get("utilization_precise", w["utilization"])) / 100
        sig[f"{SIG}{name}-Utilization"] = f"{util:.4f}"
        sig[f"{SIG}{name}-Reset"] = str(int(iso_to_epoch(w["resets_at"])))
        st = "rejected" if util >= 1 else "allowed"
        limited |= st != "allowed"
        sig[f"{SIG}{name}-Status"] = st
    if not sig:
        return None
    sig[f"{SIG}Status"] = "rejected" if limited else "allowed"
    return sig


def window(sig, name, hours, now):
    reset = sig.get(f"{SIG}{name}-Reset")
    if not reset:
        return None
    end = float(reset)
    util = float(sig.get(f"{SIG}{name}-Utilization") or 0)
    if end <= now:  # window already reset since we last saw it: fresh budget
        return {"util": 0.0, "hours_left": hours, "end": now + hours * 3600, "stale": True}
    return {"util": util, "hours_left": (end - now) / 3600, "end": end, "stale": False}


def score(f, now):
    """Return (bucket, score, reason). Higher bucket first, then higher score."""
    email = f.get("email") or f.get("label") or f.get("name")
    if f.get("disabled"):
        return -2, 0, "disabled"
    if f.get("unavailable"):
        return -2, 0, "unavailable: " + (f.get("status_message") or f.get("status") or "")
    for c in f.get("cooldowns") or []:
        return -1, 0, "cooling down"
    sig = f.get("_signals") or {}
    if not sig:
        return 2, 0, "no limit data (probe failed) -> use first to learn its limits"
    w5 = window(sig, "5h", 5, now)
    w7 = window(sig, "7d", 168, now)
    overall = sig.get(f"{SIG}Status")
    if overall and not overall.startswith("allowed") and not ((w5 and w5["stale"]) or (w7 and w7["stale"])):
        return -1, 0, f"rate limited ({overall})"
    if w5 and w5["util"] >= SAFETY:
        return -1, 0, f"5h window {w5['util']:.0%} used, resets in {w5['hours_left']:.1f}h"
    if w7 and w7["util"] >= SAFETY:
        return -1, 0, f"7d window {w7['util']:.0%} used, resets in {w7['hours_left']:.1f}h"
    rem7 = 1 - (w7["util"] if w7 else 0)
    h7 = w7["hours_left"] if w7 else 168  # no 7d data: assume a full week left
    rem5 = 1 - (w5["util"] if w5 else 0)
    low5 = rem5 < LOW_5H
    # Earliest deadline first: sooner 7d reset = higher score. Every account with a
    # healthy 5h window outranks every 5h-low one (h7 never exceeds 168).
    s = (0 if low5 else 1000) - h7
    reason = (
        f"7d {1 - rem7:.0%} used, {rem7:.0%} left, resets in {h7:.1f}h"
        + (f"; 5h {1 - rem5:.0%} used" if w5 else "")
        + (" [5h low, de-ranked]" if low5 else "")
    )
    return 1, s, reason


def plan(files, now):
    rows = []
    for f in files:
        if (f.get("provider") or f.get("type")) != "claude":
            continue
        b, s, why = score(f, now)
        rows.append({"name": f["name"], "email": f.get("email") or f["name"], "bucket": b,
                     "score": s, "why": why, "current": f.get("priority")})
    rows.sort(key=lambda r: (-r["bucket"], -r["score"], r["email"]))
    for i, r in enumerate(rows):
        r["priority"] = max(1, TOP_PRIORITY - i * STEP) if r["bucket"] >= 0 else 1
        r["role"] = "DRAIN FIRST" if i == 0 and r["bucket"] >= 0 else ("reserve" if r["bucket"] >= 0 else "parked")
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--verbose", action="store_true", help="print the ranking even when nothing changed")
    args = ap.parse_args()
    now = time.time()
    k = key()
    if auth_locked(k):
        return 0  # already logged once; stay quiet until the key changes
    files = api("GET", "/v0/management/auth-files", k=k).get("files", [])
    # The proxy drops an account's in-memory limit readings whenever its record is
    # updated (e.g. our own priority PATCH) or the proxy restarts, so remember them.
    try:
        state = json.load(open(STATE))
    except Exception:
        state = {}
    for f in files:
        sig = (f.get("quota") or {}).get("signals") or {}
        if sig:
            state[f["name"]] = {"signals": sig, "saved_at": now, "source": "proxy"}
        else:
            cached = state.get(f["name"]) or {}
            claude = (f.get("provider") or f.get("type")) == "claude"
            if claude and not f.get("disabled") and now - cached.get("saved_at", 0) >= PROBE_EVERY:
                try:
                    sig = probe(f, k)
                except AuthFailed:
                    raise
                except Exception as e:  # network hiccup: fall back to the cache
                    print(f"probe failed for {f.get('email') or f['name']}: {e}", file=sys.stderr)
                if sig:
                    state[f["name"]] = {"signals": sig, "saved_at": now, "source": "probe"}
        f["_signals"] = sig or (state.get(f["name"]) or {}).get("signals") or {}
    if not args.dry_run:
        tmp = STATE + ".tmp"
        with open(tmp, "w") as fh:
            json.dump(state, fh, indent=1)
        os.replace(tmp, STATE)
    rows = plan(files, now)
    stamp = time.strftime("%Y-%m-%d %H:%M:%S")
    changed = 0
    lines = []
    for r in rows:
        cur = r["current"]
        action = "keep"
        if cur != r["priority"]:
            action = "would set" if args.dry_run else "set"
            if not args.dry_run:
                api("PATCH", "/v8/management/credentials/fields",
                    {"name": r["name"], "priority": r["priority"]}, k=k)
                changed += 1
        lines.append(f"{stamp}  {r['role']:<11} prio {str(cur):>4} -> {r['priority']:<3} ({action})  "
                     f"{r['email']}: {r['why']}")
    if not rows:
        print(f"{stamp}  no Claude accounts found")
    elif args.dry_run or changed or args.verbose:
        print("\n".join(lines), flush=True)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except AuthFailed:
        sys.exit(1)
