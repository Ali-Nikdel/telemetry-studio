"""Export an allowlisted GitHub staging archive without local data or provider snapshots."""

import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
FILES = (
    ".gitignore", "README.md", "README.fa.md", "DATA-SOURCES.md", "RELEASE.md",
    "requirements.txt", "requirements-build.txt", "main.py", "openf1.py",
    "updater.py", "test_regression.py", "LICENSE", "screenshots/drivers.png", "screenshots/lap-comparison.png",
    "archive.py", "store.py", "live.py", "live.js", "live.css", "test_live.py", "analysis.js", "desktop.js",
    "desktop.css", "english.js", "index.html", "locale.js",
    "telemetry.js", "telemetry.css", "hotlap-logo.webp", "telemetry.ico",
    "Vazirmatn.ttf", "Vazirmatn-OFL.txt", "TelemetryStudio.spec", "TelemetryStudio.nsi",
    "package_windows.py", "package_source.py",
)


def export(output):
    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, "w", compression=ZIP_DEFLATED) as archive:
        for name in FILES:
            archive.write(ROOT / name, "TelemetryStudio/" + name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    export(parser.parse_args().output)
