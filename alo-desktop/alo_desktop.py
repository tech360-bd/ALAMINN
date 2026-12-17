#!/usr/bin/env python3
"""ALO AI Desktop — independent tkinter client for the ALO AI backend.
No third-party product dependency. Uses only the Python standard library.

Run:  python3 alo-desktop/alo_desktop.py [http://127.0.0.1:3000]
Build (Windows/macOS):  python3 -m pip install pyinstaller && pyinstaller alo_desktop.spec
"""
import json, sys, urllib.request, urllib.error, urllib.parse
from http.cookiejar import CookieJar

_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}
_MAX_RESPONSE_BYTES = 2 * 1024 * 1024


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, f"Redirect blocked ({msg})", headers, fp)


def _validate_base_url(raw: str) -> str:
    cleaned = raw.strip().rstrip("/")
    parsed = urllib.parse.urlparse(cleaned)
    scheme = (parsed.scheme or "").lower()
    host = (parsed.hostname or "").lower()
    if not host:
        raise ValueError("Invalid ALO API base URL: missing hostname")
    if scheme == "https":
        return cleaned
    if scheme == "http" and host in _LOOPBACK_HOSTS:
        return cleaned
    raise ValueError("Refusing insecure API base URL: HTTPS is required for non-loopback hosts")


class AloApi:
    """Headless-testable API client (also used by the GUI)."""
    def __init__(self, base="http://127.0.0.1:3000"):
        self.base = _validate_base_url(base)
        self.jar = CookieJar()
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self.jar),
            _NoRedirect(),
        )
        self.conversation_id = None
        self.csrf = ""
    def _call(self, method, path, payload=None):
        if not isinstance(path, str) or not path.startswith("/") or path.startswith("//"):
            raise ValueError("Invalid API path")
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {"Content-Type": "application/json", "Origin": self.base}
        if self.csrf:
            headers["x-csrf-token"] = self.csrf
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        try:
            with self.opener.open(req, timeout=30) as r:
                raw = r.read(_MAX_RESPONSE_BYTES).decode("utf-8", errors="replace")
                try:
                    return r.status, json.loads(raw or "{}")
                except json.JSONDecodeError:
                    return r.status, {"raw": raw}
        except urllib.error.HTTPError as e:
            raw = (e.read(_MAX_RESPONSE_BYTES) if e.fp else b"").decode("utf-8", errors="replace")
            try:
                return e.code, json.loads(raw or "{}")
            except json.JSONDecodeError:
                return e.code, {"error": raw or str(e.reason)}
    def health(self): return self._call("GET", "/api/health")
    def login(self, email, password):
        st, d = self._call("POST", "/api/auth/login", {"email": email, "password": password})
        if st == 200:
            _, me = self._call("GET", "/api/auth/me")
            self.csrf = me.get("csrf", "") if isinstance(me, dict) else ""
        return st, d
    def register(self, email, password, name=None):
        body = {"email": email, "password": password}
        if name:
            body["name"] = name
        st, d = self._call("POST", "/api/auth/register", body)
        if st in (200, 201):
            _, me = self._call("GET", "/api/auth/me")
            self.csrf = me.get("csrf", "") if isinstance(me, dict) else ""
        return st, d
    def logout(self): return self._call("POST", "/api/auth/logout", {})
    def chat(self, message):
        payload = {"message": message}
        if self.conversation_id:
            payload["conversationId"] = self.conversation_id
        st, d = self._call("POST", "/api/alamin-ai/chat", payload)
        if st == 200 and isinstance(d, dict):
            self.conversation_id = d.get("conversationId") or d.get("conversation_id") or self.conversation_id
        return st, d
    def projects(self): return self._call("GET", "/api/v1/public/projects")
    def services(self): return self.projects()

def launch_gui(base):
    import tkinter as tk
    from tkinter import scrolledtext
    api = AloApi(base)
    root = tk.Tk(); root.title("ALO AI Desktop — ALO LABS"); root.geometry("760x560")
    top = tk.Frame(root); top.pack(fill="x", padx=8, pady=6)
    tk.Label(top, text="Email").pack(side="left")
    email = tk.Entry(top, width=24); email.pack(side="left", padx=4)
    tk.Label(top, text="Password").pack(side="left")
    pw = tk.Entry(top, width=18, show="*"); pw.pack(side="left", padx=4)
    status = tk.Label(top, text="not signed in"); status.pack(side="left", padx=6)
    def do_login():
        st, d = api.login(email.get(), pw.get())
        status.config(text=("signed in: " + email.get()) if st == 200 else ("login failed: " + str(d.get("error", st))))
    def do_register():
        st, d = api.register(email.get(), pw.get())
        status.config(text=("registered + signed in") if st in (200, 201) else ("register failed: " + str(d.get("error", st))))
    tk.Button(top, text="Sign In", command=do_login).pack(side="left", padx=2)
    tk.Button(top, text="Register", command=do_register).pack(side="left", padx=2)
    log = scrolledtext.ScrolledText(root, wrap="word"); log.pack(fill="both", expand=True, padx=8)
    log.insert("end", "ALO AI Desktop connected to " + base + "\nSign in, then ask a question below.\n")
    bottom = tk.Frame(root); bottom.pack(fill="x", padx=8, pady=6)
    inp = tk.Entry(bottom); inp.pack(side="left", fill="x", expand=True, padx=4)
    def send():
        text = inp.get().strip()
        if not text: return
        inp.delete(0, "end"); log.insert("end", "You: " + text + "\n")
        st, d = api.chat(text)
        log.insert("end", ("ALO AI: " + d.get("reply", str(d))) + "\n"); log.see("end")
    tk.Button(bottom, text="Send", command=send).pack(side="left")
    inp.bind("<Return>", lambda e: send())
    root.mainloop()

if __name__ == "__main__":
    launch_gui(sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3000")
