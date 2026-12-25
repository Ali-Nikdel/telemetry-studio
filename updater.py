"""User-approved Windows upgrades from this project's stable GitHub releases."""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from threading import Event, Thread
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from PySide6.QtCore import QObject, Qt, Signal
from PySide6.QtWidgets import QApplication, QMessageBox, QProgressDialog

from store import atomic_write

REPO = "Ali-Nikdel/telemetry-studio"
LATEST = f"https://api.github.com/repos/{REPO}/releases/latest"
LIMIT = 512 * 1024 * 1024


class GitHubRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urlsplit(newurl)
        if target.scheme != "https" or target.netloc not in {
            "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"
        }:
            raise ValueError("Unexpected update host")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def request(url):
    return build_opener(GitHubRedirect()).open(Request(url, headers={"User-Agent": "TelemetryStudio"}), timeout=30)


def release_info(data, version):
    tag = data["tag_name"]
    if data.get("draft") or data.get("prerelease") or not re.fullmatch(r"v\d+\.\d+\.\d+", tag, re.ASCII):
        return None
    if tuple(map(int, tag[1:].split("."))) <= tuple(map(int, version.split("."))):
        return None
    name = f"TelemetryStudio-{tag[1:]}-Windows-x64-Setup.exe"
    url = f"https://github.com/{REPO}/releases/download/{tag}/{name}"
    asset = next(item for item in data["assets"] if item["name"] == name)
    if (asset["browser_download_url"] != url or not 0 < asset["size"] <= LIMIT
            or not re.fullmatch("sha256:[0-9a-f]{64}", asset["digest"])):
        raise ValueError("Unexpected installer")
    return dict(tag=tag, notes=(data.get("body") or "")[:5000], url=url, size=asset["size"],
                digest=asset["digest"][7:])


def download(info, folder, progress, canceled):
    digest = hashlib.sha256()
    size = 0
    folder.mkdir(exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile(dir=folder, suffix=".part", delete=False) as output:
        part = Path(output.name)
    try:
        with request(info["url"]) as stream, part.open("wb") as output:
            while chunk := stream.read(256 * 1024):
                if canceled.is_set():
                    raise InterruptedError()
                size += len(chunk)
                if size > info["size"]:
                    raise ValueError("Size mismatch")
                digest.update(chunk)
                output.write(chunk)
                progress(size * 100 // info["size"])
        if size != info["size"] or digest.hexdigest() != info["digest"]:
            raise ValueError("Installer verification failed")
        target = part.with_suffix(".exe")
        part.replace(target)
        return target
    finally:
        part.unlink(missing_ok=True)


class Updates(QObject):
    done = Signal(object)
    progress = Signal(int)

    def __init__(self, window, sessions, version):
        super().__init__(window)
        self.window, self.sessions, self.version = window, sessions, version
        self.skip = sessions.data_dir / "skipped-release.txt"
        self.busy = False
        self.dialog = None
        self.cancel = Event()
        self.done.connect(self.finish)
        self.progress.connect(self.advance)

    def tr_label(self, fa, en):
        return en if self.sessions.language() == "en" else fa

    def check(self, manual=False):
        if self.busy:
            self.manual |= manual
            return
        self.manual = manual
        self.busy = True
        Thread(target=self.worker, daemon=True).start()

    def worker(self, info=None):
        try:
            if info is None:
                with request(LATEST) as response:
                    result = release_info(json.loads(response.read(1024 * 1024)), self.version)
            else:
                result = download(info, self.sessions.data_dir / "updates", self.progress.emit, self.cancel)
        except Exception as error:
            result = error
        try:
            self.done.emit(result)
        except RuntimeError:
            pass  # The window was closed during the background request.

    def advance(self, percent):
        if self.dialog and not self.cancel.is_set():
            self.dialog.setValue(percent)

    def finish(self, result):
        self.busy = False
        tr = self.tr_label
        title = "Telemetry Studio"
        if self.dialog:
            self.dialog.hide()
            self.dialog.deleteLater()
            self.dialog = None
            if self.cancel.is_set():
                if isinstance(result, Path):
                    result.unlink(missing_ok=True)
                return
            if isinstance(result, Path):
                try:
                    args = [str(result)]
                    if getattr(sys, "frozen", False) and Path(sys.executable).with_name("TelemetryStudio.install").is_file():
                        args.extend(["/S", f"/UPDATE={os.getpid()}"])
                    subprocess.Popen(args, cwd=result.parent)
                    QApplication.quit()
                    return
                except OSError:
                    pass
            QMessageBox.warning(self.window, title, tr("دریافت، تأیید یا اجرای فایل نصب ممکن نشد.",
                                                       "Could not download, verify or launch setup."))
            return
        if not result or isinstance(result, Exception):
            if self.manual:
                message = tr("نسخهٔ شما به‌روز است.", "You're up to date.") if result is None else tr(
                    "بررسی نسخه انجام نشد. اتصال به گیت‌هاب را بررسی کنید.", "Could not check GitHub for updates.")
                QMessageBox.information(self.window, title, message)
            return
        try:
            if not self.manual and self.skip.read_text("ascii") == result["tag"]:
                return
        except (OSError, UnicodeError):
            pass
        box = QMessageBox(self.window)
        box.setWindowTitle(title + " " + result["tag"])
        box.setTextFormat(Qt.TextFormat.PlainText)
        box.setText(tr("نسخهٔ جدید آماده است. با نصب، برنامه بسته می‌شود.",
                       "Update available. Installing will close this app."))
        notes = result["notes"]
        if self.sessions.language() == "fa" and "## فارسی" in notes:
            notes = notes.split("## فارسی", 1)[1].strip()
        box.setInformativeText(notes[:650])
        box.setDetailedText(result["notes"])
        install = box.addButton(tr("دریافت و نصب", "Download and install"), QMessageBox.ButtonRole.AcceptRole)
        skip = box.addButton(tr("رد این نسخه", "Skip version"), QMessageBox.ButtonRole.ActionRole)
        later = box.addButton(tr("بعداً", "Later"), QMessageBox.ButtonRole.RejectRole)
        box.setDefaultButton(later)
        box.exec()
        if box.clickedButton() == skip:
            try:
                atomic_write(self.skip, result["tag"].encode("ascii"))
            except OSError:
                QMessageBox.warning(self.window, title, tr("ذخیره نشد", "Could not save preference"))
        elif box.clickedButton() == install:
            self.busy = True
            self.cancel.clear()
            self.dialog = QProgressDialog(tr("دریافت و بررسی فایل نصب", "Downloading and verifying setup"),
                                          tr("لغو", "Cancel"), 0, 100, self.window)
            self.dialog.setAutoClose(False)
            self.dialog.setAutoReset(False)
            self.dialog.setWindowModality(Qt.WindowModality.WindowModal)
            self.dialog.canceled.connect(self.cancel.set)
            self.dialog.show()
            Thread(target=self.worker, args=(result,), daemon=True).start()
