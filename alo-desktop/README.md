# ALO AI Desktop (ported from the ALO platform prototype)
Independent Tkinter client for the ALAMINN backend. Run against a dev server:
  python3 alo-desktop/alo_desktop.py http://127.0.0.1:3000
Login uses the site's staff auth (/api/auth/login); chat uses the public
/api/alamin-ai/chat route (works signed-in or as visitor). Build a real
binary with the included PyInstaller spec: pyinstaller alo_desktop.spec
