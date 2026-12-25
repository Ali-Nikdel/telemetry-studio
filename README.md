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

Open **Live Timing** to connect automatically. Pause, seek, step by five seconds, or return to live within the 30-minute rolling buffer. The player displays the current frame time and the offset from live.

Compare up to four drivers, view track conditions, or open the map, comparison, or race control in a separate window. Live positions and car telemetry appear when the feed provides them.

Use the star beside a driver to keep them at the top. **Save layout** records the main window and open panels. **Restore layout** reopens that set. Turn on sound in the main live view for red flags, safety cars and fastest lap improvements. Playback holds the paused frame even when it leaves the buffer. Play resumes at the oldest available frame in that case.

Freshness reflects the age of the latest received data. Feed lag compares the provider timestamp with the computer clock at receipt. Check the system clock if this value looks unusual.

## Updates and recovery

The app checks the latest stable GitHub release at startup. Choose **Download and install**, **Later** or **Skip version**. **Check for updates** also shows skipped versions. The app verifies the installer size and SHA-256 against GitHub metadata before launching it. Save your work before installing. Installed builds restart after the update. Source and portable builds open the Windows installer.

When a lap download fails, other charts remain available. Temporary connection failures trigger another attempt. The app keeps a local backup of saved comparisons and preserves a damaged file when recovering it. If no readable backup exists, writes are blocked to protect the original.

## Build on Windows

    .\.venv\Scripts\python.exe -m pip install -r requirements-build.txt
    .\.venv\Scripts\python.exe -m PyInstaller --noconfirm TelemetryStudio.spec
    .\.venv\Scripts\python.exe package_windows.py --version 1.7.0 --build dist/TelemetryStudio --output releases --makensis "C:\path\to\makensis.exe" --installer-only

The installer requires NSIS 3 with standard MUI2 includes. Extract the entire portable ZIP before running the executable. The portable copy writes preferences to its adjacent Data directory. The installed version uses %LOCALAPPDATA%\TelemetryStudio.

## Contributing and publication

Run **python -m compileall .** and verify UI changes in the Windows app. Keep API credentials, private data, downloaded provider snapshots, and compiled executables out of commits. [Publishing checklist](RELEASE.md) · [Data and third-party notices](DATA-SOURCES.md)
