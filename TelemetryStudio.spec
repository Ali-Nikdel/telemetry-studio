# -*- mode: python ; coding: utf-8 -*-

from pathlib import Path


source = Path(SPECPATH)
resources = [
    "index.html",
    "desktop.css",
    "desktop.js",
    "live.js",
    "live.css",
    "english.js",
    "locale.js",
    "hotlap-logo.webp",
    "analysis.js",
    "telemetry.css",
    "telemetry.js",
    "telemetry.ico",
    "Vazirmatn.ttf",
    "Vazirmatn-OFL.txt",
]
a = Analysis(
    [str(source / "main.py")],
    pathex=[str(source)],
    datas=[(str(source / name), ".") for name in resources],
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="TelemetryStudio",
    console=False,
    icon=str(source / "telemetry.ico"),
)
coll = COLLECT(exe, a.binaries, a.datas, name="TelemetryStudio")
