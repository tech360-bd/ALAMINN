# PyInstaller spec — build a genuine desktop binary:
#   pip install pyinstaller && pyinstaller alo_desktop.spec
# Produces dist/ALO-AI-Desktop(.exe). Unsigned builds may trigger OS warnings;
# code-signing is a separate owner step. Never publish a fabricated installer.
a = Analysis(['alo_desktop.py'], pathex=[], binaries=[], datas=[], hiddenimports=[], hookspath=[], hooksconfig={}, runtime_hooks=[], excludes=[], noarchive=False)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, a.binaries, a.datas, [], name='ALO-AI-Desktop', debug=False, bootloader_ignore_signals=False, strip=False, upx=True, console=False)
