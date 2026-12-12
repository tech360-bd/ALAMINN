#!/usr/bin/env python3
"""ALO AI Desktop — independent tkinter client for the ALO AI backend.
No third-party product dependency. Uses only the Python standard library.

Run:  python3 desktop/alo_desktop.py [http://localhost:8080]
Build (Windows/macOS):  python3 -m pip install pyinstaller && pyinstaller alo_desktop.spec
"""
import json, sys, urllib.request, urllib.error
from http.cookiejar import CookieJar

class AloApi:
    """Headless-testable API client (also used by the GUI)."""
    def __init__(self, base="http://127.0.0.1:8080"):
        self.base = base.rstrip("/")
        self.jar = CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.conversation_id = None
        self.csrf = ""
    def _call(self, method, path, payload=None):
        data = json.dumps(payload).encode() if payload is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method,
                                       headers={"Content-Type": "application/json", "x-csrf-token": self.csrf})
        try:
            with self.opener.open(req, timeout=30) as r:
                return r.status, json.loads(r.read().decode() or "{}")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode() or "{}")
    def health(self): return self._call("GET", "/api/health")
    def login(self, email, password):
        st, d = self._call("POST", "/api/auth/login", {"email": email, "password": password})
        if st == 200:
            _, me = self._call("GET", "/api/me"); self.csrf = me.get("csrf", "")
        return st, d
    def register(self, email, password):
        st, d = self._call("POST", "/api/auth/register", {"email": email, "password": password})
        if st in (200, 201):
            _, me = self._call("GET", "/api/me"); self.csrf = me.get("csrf", "")
        return st, d
    def logout(self): return self._call("POST", "/api/auth/logout", {})
    def chat(self, message):
        st, d = self._call("POST", "/api/alamin-ai/chat", {"message": message, "conversation_id": self.conversation_id})
        if st == 200: self.conversation_id = d.get("conversation_id", self.conversation_id)
        return st, d
    def services(self): return self._call("GET", "/api/services")

def launch_gui(base):
    import tkinter as tk
    from tkinter import messagebox, scrolledtext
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
    launch_gui(sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8080")
