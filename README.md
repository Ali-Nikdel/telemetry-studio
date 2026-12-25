# Telemetry Studio

Telemetry Studio is an independent Windows app for historical Formula 1 lap comparison from 2026 onward. It supports Persian and English, on-demand telemetry, and saved comparisons.

[راهنمای فارسی](README.fa.md)

## Run from source

Use 64-bit Python 3.10 or later on Windows 10 or 11.

    py -3.12 -m venv .venv
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt
    .\.venv\Scripts\python.exe main.py

On launch, Telemetry Studio refreshes the OpenF1 session list, opens the latest completed session and compares the fastest laps of the two quickest drivers. To change the comparison, select a session and laps, then choose **Load and display laps**. OpenF1 may temporarily limit public access during live sessions.

## Screenshots

![Speed, lap delta, circuit map and sector times in the Windows app](screenshots/lap-comparison.png)

![Driver selection in Telemetry Studio](screenshots/drivers.png)

## Live timing

Open **Live Timing** to connect automatically. Pause, seek, step by five seconds, or return to live within the 120-second rolling buffer. The player displays the current frame time and the offset from live.

Compare up to four drivers, view track conditions, or open the map, comparison, or race control in a separate window. Live positions and car telemetry appear when the feed provides them.

## Build on Windows

    .\.venv\Scripts\python.exe -m pip install -r requirements-build.txt
    .\.venv\Scripts\python.exe -m PyInstaller --noconfirm TelemetryStudio.spec
    .\.venv\Scripts\python.exe package_windows.py --version 1.5.3 --build dist/TelemetryStudio --output releases --makensis "C:\path\to\makensis.exe" --installer-only

The installer requires NSIS 3 with standard MUI2 includes. Extract the entire portable ZIP before running the executable. The portable copy writes preferences to its adjacent Data directory. The installed version uses %LOCALAPPDATA%\TelemetryStudio.

## Contributing and publication

Run **python -m compileall .** and verify UI changes in the Windows app. Keep API credentials, private data, downloaded provider snapshots, and compiled executables out of commits. [Publishing checklist](RELEASE.md) · [Data and third-party notices](DATA-SOURCES.md)
