# Telemetry Studio

Telemetry Studio is an independent Windows app for historical Formula 1 lap comparison from 2026 onward. It supports Persian and English, on-demand telemetry, and saved comparisons.

[راهنمای فارسی](README.fa.md)

## Run from source

Use 64-bit Python 3.10 or later on Windows 10 or 11.

    py -3.12 -m venv .venv
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt
    .\.venv\Scripts\python.exe main.py

The source distribution fills its session list from OpenF1 on the first successful connection. Choose a session and laps, then select **Load and display laps**. WordPress is unnecessary.

## Build on Windows

    .\.venv\Scripts\python.exe -m pip install -r requirements-build.txt
    .\.venv\Scripts\python.exe -m PyInstaller --noconfirm TelemetryStudio.spec
    .\.venv\Scripts\python.exe package_windows.py --version 1.4.8 --build dist/TelemetryStudio --output releases --makensis "C:\path\to\makensis.exe"

The installer requires NSIS 3 with standard MUI2 includes. Extract the entire portable ZIP before running the executable. The portable copy writes preferences to its adjacent Data directory. The installed version uses %LOCALAPPDATA%\TelemetryStudio.

## Contributing and publication

Run **python -m compileall .** and verify UI changes in the Windows app. Keep API credentials, private data, downloaded provider snapshots, and compiled executables out of commits. [Publishing checklist](RELEASE.md) · [Data and third-party notices](DATA-SOURCES.md)
