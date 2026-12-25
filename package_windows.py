"""Package a PyInstaller Windows build as a portable ZIP and per-user setup."""

import argparse
import shutil
import subprocess
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


def package(folder, output, makensis, version, installer_only=False):
    source = Path(__file__).resolve().parent
    if not (folder / "TelemetryStudio.exe").is_file() or not (folder / "_internal").is_dir():
        raise FileNotFoundError("Build TelemetryStudio.spec before packaging")
    if (folder / "portable.flag").exists() or (folder / "Data").exists():
        raise ValueError("Use a clean application build as the packaging input")

    output.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source / "README.fa.md", folder / "README.fa.md")
    notices = source / "DATA-SOURCES.md"
    if notices.is_file():
        shutil.copyfile(notices, folder / notices.name)
    files = sorted(item for item in folder.rglob("*") if item.is_file())
    if not installer_only:
        release = output / f"TelemetryStudio-{version}-Windows-x64-Portable.zip"
        partial = release.with_suffix(".zip.tmp")
        with ZipFile(partial, "w", compression=ZIP_DEFLATED, compresslevel=3) as archive:
            for item in files:
                archive.write(item, "TelemetryStudio/" + item.relative_to(folder).as_posix())
            archive.writestr("TelemetryStudio/portable.flag", "Telemetry Studio portable mode\n")
        with ZipFile(partial) as archive:
            if archive.testzip() is not None:
                raise ValueError("Portable ZIP failed its CRC verification")
        partial.replace(release)
        print(release, flush=True)

    uninstall = folder.parent / "uninstall-files.nsh"
    dirs = sorted((item for item in folder.rglob("*") if item.is_dir()),
                  key=lambda item: (-len(item.parts), item))
    commands = [f'Delete "$INSTDIR\\{item.relative_to(folder)}"' for item in files]
    commands.extend(f'RMDir "$INSTDIR\\{item.relative_to(folder)}"' for item in dirs)
    uninstall.write_text("\n".join(commands) + "\n", encoding="utf-8-sig")
    setup = output / f"TelemetryStudio-{version}-Windows-x64-Setup.exe"
    subprocess.run([str(makensis), "/V2", f"/DRELEASE_VERSION={version}", f"/DAPP_FILES={folder}",
                    f"/DSETUP_EXE={setup}", f"/DUNINSTALL_FILES={uninstall}", str(source / "TelemetryStudio.nsi")],
                   cwd=source, check=True)
    print(setup, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--makensis", type=Path, required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--installer-only", action="store_true")
    args = parser.parse_args()
    package(args.build.resolve(), args.output.resolve(), args.makensis.resolve(), args.version, args.installer_only)
