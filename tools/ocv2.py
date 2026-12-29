#!/usr/bin/env python3
"""Drive OpenCode v2 on Noble 4 (laptop, 10.0.1.3) over its HTTP API from Noble 3.

The Noble 3 `opencode` CLI (1.19.6) cannot attach to a v2 server ("Session not found");
this talks to /api/* directly (basic auth: user "opencode", password from env).

Env:
  OC_REMOTE_URL       default http://10.0.1.3:4096
  OC_REMOTE_USER      default opencode
  OC_REMOTE_PASSWORD  required (temporary value was set at deploy time; rotate and update)
  OC_REMOTE_MODEL     default opencode-go/deepseek-v4.1-flash

Usage:
  ocv2.py health
  ocv2.py sessions [--limit 20]
  ocv2.py run --dir /abs/path --task "..." [--title T] [--model provider/id]
              [--session SES] [--timeout 1800] [--auto-allow] [--json]
  ocv2.py send --session SES --text "..."
  ocv2.py tail --session SES [--limit 20]
  ocv2.py wait --session SES [--timeout 1800] [--auto-allow]
  ocv2.py rm --session SES

run: creates a session (build agent) at --dir on the laptop (or continues --session), sends the
prompt, waits until the session goes idle, and prints outcome + the last assistant text.
--auto-allow answers every pending permission request with "always" (use only for repos you own).
"""
import argparse, base64, json, os, sys, time, urllib.error, urllib.request

BASE = os.environ.get("OC_REMOTE_URL", "http://10.0.1.3:4096").rstrip("/")
USER = os.environ.get("OC_REMOTE_USER", "opencode")
PASSWORD = os.environ.get("OC_REMOTE_PASSWORD")
MODEL = os.environ.get("OC_REMOTE_MODEL", "opencode-go/deepseek-v4.1-flash")


def _auth_header():
    if not PASSWORD:
        sys.exit("OC_REMOTE_PASSWORD is not set")
    return "Basic " + base64.b64encode(f"{USER}:{PASSWORD}".encode()).decode()


def api(method, path, body=None, timeout=60):
    r = urllib.request.Request(
        BASE + path,
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
    )
    r.add_header("Authorization", _auth_header())
    r.add_header("Content-Type", "application/json")
    r.add_header("Accept", "application/json")
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            raw = resp.read().decode()
            return resp.status, (json.loads(raw) if raw.strip() else None)
    except urllib.error.HTTPError as e:
        raw = e.read().decode(errors="replace")
        raise RuntimeError(f"{method} {path} -> HTTP {e.code}: {raw[:400]}")
    except urllib.error.URLError as e:
        raise RuntimeError(f"{method} {path} -> {e}")


def split_model(m):
    if not m:
        return None
    if "/" not in m:
        sys.exit(f"model must be provider/id, got: {m}")
    prov, mid = m.split("/", 1)
    return {"providerID": prov, "id": mid}


def messages(sid, limit=200):
    _, res = api("GET", f"/api/session/{sid}/message?limit={limit}")
    return (res or {}).get("data", [])


def text_of(msg):
    out = []
    for c in msg.get("content") or []:
        if c.get("type") == "text" and c.get("text"):
            out.append(c["text"])
    return "\n".join(out)


def last_idle(sid, after=0):
    idle = None
    for m in messages(sid):
        if m.get("type") == "idle" and (m.get("time") or {}).get("created", 0) > after:
            idle = m
    return idle


def allow_pending(sid, auto_allow, seen):
    """Reply 'always' to pending permission requests when auto_allow is on.
    Returns the list of pending requests that were NOT answered."""
    try:
        _, res = api("GET", f"/api/session/{sid}/permission")
    except RuntimeError:
        return []
    pending = (res or {}).get("data", [])
    left = []
    for p in pending:
        pid = p.get("id")
        if not pid:
            continue
        if auto_allow:
            if pid in seen:
                continue
            seen.add(pid)
            api("POST", f"/api/session/{sid}/permission/{pid}/reply",
                {"decision": "always"})
            print(f"[perm] auto-allowed {p.get('action')} {p.get('resources')}")
        else:
            left.append(p)
    return left


def wait_idle(sid, timeout=1800, auto_allow=False, after=0, quiet=False):
    seen = set()
    t0 = time.time()
    while True:
        left = allow_pending(sid, auto_allow, seen)
        idle = last_idle(sid, after)
        if idle is not None:
            return idle
        if left and not auto_allow:
            print("[perm] pending permission request — not auto-allowed:", json.dumps(left)[:400])
            print("       re-run with --auto-allow or answer via the API; waiting anyway…")
        if time.time() - t0 > timeout:
            return None
        time.sleep(2)


def assistant_after(sid, t0):
    out = []
    for m in messages(sid):
        if m.get("type") == "assistant" and (m.get("time") or {}).get("created", 0) >= t0:
            out.append(m)
    # messages() order is newest-first; reverse to chronological
    return list(reversed(out))


def cmd_health(args):
    _, res = api("GET", "/api/info")
    print(json.dumps(res))


def cmd_sessions(args):
    _, res = api("GET", f"/api/session?limit={args.limit}")
    for s in (res or {}).get("data", []):
        t = s.get("time") or {}
        print(f"{s.get('id')}  [{s.get('outcome') or '-'}]  {(s.get('title') or '')[:60]!r}  "
              f"dir={((s.get('location') or {}).get('directory'))}  updated={t.get('updated')}")


def cmd_run(args):
    if args.session:
        sid = args.session
    else:
        body = {"title": args.title or (args.task[:60] if args.task else "noble1 task"),
                "agent": "build"}
        mdl = split_model(args.model or MODEL)
        if mdl:
            body["model"] = mdl
        if args.dir:
            body["location"] = {"directory": args.dir}
        _, res = api("POST", "/api/session", body)
        sid = (res or {}).get("data", {}).get("id") or (res or {}).get("id")
        if not sid:
            sys.exit(f"no session id in response: {str(res)[:300]}")
        print(f"session: {sid}")
    t0 = int(time.time() * 1000)
    api("POST", f"/api/session/{sid}/prompt", {"text": args.task})
    idle = wait_idle(sid, timeout=args.timeout, auto_allow=args.auto_allow, after=t0)
    out = {"session": sid, "outcome": (idle or {}).get("outcome"), "text": ""}
    asst = assistant_after(sid, t0)
    if asst:
        out["text"] = text_of(asst[-1])
    if args.json:
        print(json.dumps(out))
    else:
        print(f"outcome: {out['outcome']}  (session {sid})")
        print(out["text"])
    if idle is None:
        sys.exit(2)


def cmd_send(args):
    api("POST", f"/api/session/{args.session}/prompt", {"text": args.text})
    print("sent")


def cmd_tail(args):
    for m in list(reversed(messages(args.session)))[-args.limit:]:
        t = m.get("type")
        if t == "assistant":
            print(f"[assistant] {text_of(m)[:2000]}")
        elif t == "user":
            print(f"[user] {(m.get('text') or '')[:500]}")
        elif t == "idle":
            print(f"[idle] outcome={m.get('outcome')}")


def cmd_wait(args):
    idle = wait_idle(args.session, timeout=args.timeout, auto_allow=args.auto_allow)
    print(json.dumps({"outcome": (idle or {}).get("outcome")}))
    if idle is None:
        sys.exit(2)


def cmd_rm(args):
    api("DELETE", f"/api/session/{args.session}")
    print("deleted")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("health").set_defaults(fn=cmd_health)

    s = sub.add_parser("sessions"); s.add_argument("--limit", type=int, default=20); s.set_defaults(fn=cmd_sessions)

    s = sub.add_parser("run")
    s.add_argument("--dir", help="absolute directory on the laptop (location.directory)")
    s.add_argument("--task", required=True, help="prompt text")
    s.add_argument("--title"); s.add_argument("--model"); s.add_argument("--session")
    s.add_argument("--timeout", type=int, default=1800)
    s.add_argument("--auto-allow", action="store_true")
    s.add_argument("--json", action="store_true")
    s.set_defaults(fn=cmd_run)

    s = sub.add_parser("send"); s.add_argument("--session", required=True); s.add_argument("--text", required=True); s.set_defaults(fn=cmd_send)

    s = sub.add_parser("tail"); s.add_argument("--session", required=True); s.add_argument("--limit", type=int, default=9); s.set_defaults(fn=cmd_tail)

    s = sub.add_parser("wait"); s.add_argument("--session", required=True); s.add_argument("--timeout", type=int, default=1800); s.add_argument("--auto-allow", action="store_true"); s.set_defaults(fn=cmd_wait)

    s = sub.add_parser("rm"); s.add_argument("--session", required=True); s.set_defaults(fn=cmd_rm)

    a = p.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
