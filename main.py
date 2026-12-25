import json
import os
import re
import sys
from contextlib import suppress
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from secrets import token_urlsafe
from tempfile import NamedTemporaryFile
from threading import Thread
from urllib.parse import parse_qs, urlsplit
from urllib.error import HTTPError

from PySide6.QtCore import QTimer, QSettings, QStandardPaths, QUrl, Qt
from PySide6.QtGui import QDesktopServices, QIcon, QKeySequence, QShortcut
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineProfile, QWebEngineSettings
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWidgets import QApplication, QFileDialog, QMainWindow, QMessageBox

from archive import ArchiveSync
from live import LiveTiming, MAX_DELAY
from openf1 import InvalidAccessToken, LiveAccessRestricted, NoSessionData, set_access_token
from store import Sessions
from updater import Updates


APP_DIR = Path(__file__).resolve().parent
VERSION = "1.7.0"
ICON = APP_DIR / "telemetry.ico"
STATIC = {
    "": (APP_DIR / "index.html", "text/html; charset=utf-8"),
    "desktop.js": (APP_DIR / "desktop.js", "text/javascript; charset=utf-8"),
    "desktop.css": (APP_DIR / "desktop.css", "text/css; charset=utf-8"),
    "live.js": (APP_DIR / "live.js", "text/javascript; charset=utf-8"),
    "live.css": (APP_DIR / "live.css", "text/css; charset=utf-8"),
    "locale.js": (APP_DIR / "locale.js", "text/javascript; charset=utf-8"),
    "english.js": (APP_DIR / "english.js", "text/javascript; charset=utf-8"),
    "hotlap-logo.webp": (APP_DIR / "hotlap-logo.webp", "image/webp"),
    "telemetry.js": (APP_DIR / "telemetry.js", "text/javascript; charset=utf-8"),
    "analysis.js": (APP_DIR / "analysis.js", "text/javascript; charset=utf-8"),
    "telemetry.css": (APP_DIR / "telemetry.css", "text/css; charset=utf-8"),
    "vazirmatn.ttf": (APP_DIR / "Vazirmatn.ttf", "font/ttf"),
}
JSON = "application/json; charset=utf-8"
CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "connect-src 'self'; img-src 'self' blob: https://www.formula1.com https://media.formula1.com; "
       "font-src 'self'; base-uri 'none'; frame-ancestors 'none'")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def reply(self, code, content, mime=JSON):
        with suppress(ConnectionError):
            self.send_response(code)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(content)))
            self.send_header("Content-Security-Policy", CSP)
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(content)

    def json_reply(self, code, data):
        self.reply(code, json.dumps(data).encode())

    def route(self):
        target = urlsplit(self.path)
        if self.headers.get("Host") != self.server.host or not target.path.startswith(self.server.prefix):
            raise FileNotFoundError()
        return target.path[len(self.server.prefix):], target.query

    def do_GET(self):
        try:
            route, query = self.route()
            sessions = self.server.sessions
            if route in STATIC:
                path, mime = STATIC[route]
                self.reply(200, path.read_bytes(), mime)
            elif route == "catalog":
                archive = getattr(self.server, "archive", None)
                self.json_reply(200, {**sessions.catalog(), "sync": archive.state() if archive else {}})
            elif route == "comparisons":
                self.json_reply(200, sessions.workspaces())
            elif route == "live-pins":
                self.json_reply(200, sessions.pins())
            elif route == "language":
                self.json_reply(200, {"language": sessions.language()})
            elif route == "live-state":
                params = parse_qs(query)
                delay = int(params.get("delay", ["0"])[0])
                cursor = float(params["at"][0]) if "at" in params else None
                self.json_reply(200, self.server.live.view(max(0, min(MAX_DELAY, delay)), cursor))
            elif route == "live-circuit":
                params = parse_qs(query)
                circuit = int(params["circuit"][0])
                year = int(params["year"][0])
                if not 1 <= circuit <= 9999 or not 2026 <= year <= 2100:
                    raise ValueError("Invalid circuit")
                self.json_reply(200, sessions.geometry(circuit, year))
            elif route.startswith("maps/"):
                _, key, name = route.split("/")
                self.json_reply(200, sessions.track(key, name, parse_qs(query).get("batch", [""])[0]))
            elif route.startswith("online/"):
                _, key, name = route.split("/")
                if name == "session.json":
                    self.json_reply(200, sessions.online_session(key, parse_qs(query).get("batch", [""])[0])[0])
                elif name == "progress.json":
                    self.json_reply(200, sessions.session_progress(key))
                elif name == "conditions.json":
                    self.json_reply(200, sessions.conditions(key, parse_qs(query).get("batch", [""])[0]))
                else:
                    self.json_reply(200, sessions.online_lap(key, name, parse_qs(query).get("batch", [""])[0]))
            elif route.startswith("laps/"):
                _, session, lap = route.split("/")
                self.json_reply(200, sessions.local[session][1][lap])
            else:
                raise FileNotFoundError()
        except LiveAccessRestricted:
            self.json_reply(503, {"error": "live-restricted", "retryAfter": 60})
        except InvalidAccessToken:
            self.json_reply(401, {"error": "unauthorized"})
        except HTTPError as error:
            if error.code == 429:
                delay = error.headers.get("Retry-After", "")
                self.json_reply(429, {"error": "rate-limit", "retryAfter": min(300, int(delay)) if delay.isdecimal() else 60})
            else:
                self.json_reply(502, {"error": "connection"})
        except (FileNotFoundError, KeyError, NoSessionData):
            self.json_reply(404, {"error": "unavailable"})
        except (OSError, ValueError, TypeError, AttributeError, OverflowError):
            self.json_reply(502, {"error": "connection"})

    def do_POST(self):
        try:
            route, query = self.route()
            if self.headers.get("Origin") != "http://" + self.server.host:
                self.json_reply(403, {})
                return
            if route == "refresh":
                self.server.archive.refresh_now()
                self.json_reply(202, {})
                return
            if route in {"live-start", "live-stop"}:
                action = self.server.live.start if route == "live-start" else self.server.live.stop
                action()
                self.json_reply(202, {})
                return
            if route in {"live-pins", "save-comparison", "remove-comparison", "openf1-token", "cancel", "language"}:
                length = int(self.headers.get("Content-Length", 0))
                if not 0 < length <= 128 * 1024:
                    raise ValueError("Invalid settings size")
                data = json.loads(self.rfile.read(length))
                sessions = self.server.sessions
                if route == "live-pins":
                    self.json_reply(200, sessions.pins(data["pins"]))
                    return
                if route == "language":
                    sessions.set_language(data["language"])
                    self.json_reply(200, {})
                    return
                if route == "save-comparison":
                    self.json_reply(200, {"id": sessions.save_workspace(data)})
                    return
                if route == "remove-comparison":
                    sessions.remove_workspace(data["id"])
                elif route == "openf1-token":
                    token = data["token"].strip()
                    if token and not re.fullmatch(r"[A-Za-z0-9._~-]{20,3000}", token):
                        raise ValueError("Invalid OpenF1 token")
                    set_access_token(token)
                    self.server.archive.refresh_now()
                else:
                    sessions.cancel_batch(data["token"])
                self.json_reply(200, {})
                return
            raise FileNotFoundError()
        except FileNotFoundError:
            self.json_reply(404, {})
        except ConnectionError:
            pass
        except (OSError, ValueError, KeyError, TypeError, AttributeError, OverflowError, RecursionError):
            self.json_reply(422, {})


class TelemetryPage(QWebEnginePage):
    def __init__(self, origin, parent, profile=None):
        if profile is None:
            super().__init__(parent)
        else:
            super().__init__(profile, parent)
        self.origin = origin
        self.open_live_window = None
        self.action = None

    def acceptNavigationRequest(self, url, kind, is_main_frame):
        live_route = url.toString().removeprefix(self.origin)
        if live_route in {"updates", "layout-save", "layout-restore"}:
            if is_main_frame and self.action:
                QTimer.singleShot(0, lambda: self.action(live_route))
            return False
        if live_route in {"live-window", "live-window/map", "live-window/compare", "live-window/control"}:
            if is_main_frame and self.open_live_window:
                self.open_live_window(live_route.partition("/")[2])
            return False
        if url.toString().startswith(self.origin):
            return True
        if kind == QWebEnginePage.NavigationType.NavigationTypeLinkClicked and url.scheme() == "https":
            QDesktopServices.openUrl(url)
        return False


def save_download(download, window, language):
    name = download.suggestedFileName()
    suffix = Path(name).suffix.lower()
    filters = {".csv": "CSV (*.csv)", ".png": "PNG (*.png)"}
    if suffix not in filters:
        download.cancel()
        return
    documents = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DocumentsLocation)
    title = "Save export" if language == "en" else "ذخیرهٔ خروجی"
    path, _ = QFileDialog.getSaveFileName(window, title, str(Path(documents) / name), filters[suffix])
    if not path:
        download.cancel()
        return
    target = Path(path)
    download.setDownloadDirectory(str(target.parent))
    download.setDownloadFileName(target.name)
    download.accept()


def app_storage():
    launcher = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else APP_DIR
    portable = "--portable" in sys.argv or (launcher / "portable.flag").is_file()
    if portable:
        return launcher / "Data", True
    base = os.environ.get("LOCALAPPDATA") or QStandardPaths.writableLocation(
        QStandardPaths.StandardLocation.GenericDataLocation)
    return Path(base) / "TelemetryStudio", False


def bind_chart_zoom(window, page):
    for keys, direction in ((("Ctrl++", "Ctrl+=", "Ctrl+Shift+=", "Ctrl+Num++"), "in"),
                            (("Ctrl+-", "Ctrl+Num+-"), "out")):
        shortcut = QShortcut(window)
        shortcut.setKeys([QKeySequence(key) for key in keys])
        shortcut.activated.connect(lambda action=direction: page.runJavaScript(
            f"document.dispatchEvent(new Event('telemetry-zoom-{action}'))"))


def enable_full_screen(window, page):
    was_maximized = False

    def change(request):
        nonlocal was_maximized
        request.accept()
        if request.toggleOn():
            was_maximized = window.isMaximized()
            window.showFullScreen()
        elif was_maximized:
            window.showMaximized()
        else:
            window.showNormal()

    page.settings().setAttribute(QWebEngineSettings.WebAttribute.FullScreenSupportEnabled, True)
    page.fullScreenRequested.connect(change)


class LiveWindow(QMainWindow):
    def __init__(self, owner, origin, profile, data_dir, panel=""):
        super().__init__(owner, Qt.WindowType.Window)
        self.setWindowTitle("Telemetry Studio · Live Timing")
        self.setMinimumSize(550, 360)
        self.resize(1120, 720)
        self.settings = QSettings(str(data_dir / ("live-window" + ("-" + panel if panel else "") + ".ini")),
                                  QSettings.Format.IniFormat)
        view = QWebEngineView(self)
        page = TelemetryPage(origin, view, profile)
        view.setPage(page)
        enable_full_screen(self, page)
        self.setCentralWidget(view)
        view.load(QUrl(origin + "?view=live" + ("&panel=" + panel if panel else "")))
        saved = self.settings.value("geometry")
        restored = saved is not None and self.restoreGeometry(saved)
        if not restored or not any(screen.availableGeometry().contains(self.geometry().center())
                                   for screen in QApplication.screens()):
            if not place_on_left_screen(self, QApplication.instance()):
                self.move(owner.geometry().topLeft())

    def save_location(self):
        self.settings.setValue("geometry", self.saveGeometry())
        self.settings.sync()

    def closeEvent(self, event):
        self.save_location()
        super().closeEvent(event)


def main():
    app = QApplication(sys.argv)
    app.setApplicationName("Telemetry Studio")
    app.setApplicationVersion(VERSION)
    app.setWindowIcon(QIcon(str(ICON)))
    data_dir, portable = app_storage()
    window = QMainWindow()
    window.setWindowTitle(f"Telemetry Studio {VERSION}")
    window.setMinimumSize(620, 490)
    window.resize(1410, 920)
    if "--qa-left-screen" in sys.argv and not place_on_left_screen(window, app):
        return 2
    try:
        data_dir.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=data_dir):
            pass
    except OSError:
        message = ("پوشهٔ پرتابل قابل نوشتن نیست. پوشهٔ استخراج‌شده را به محل قابل نوشتن منتقل کنید."
                   if portable else "پوشهٔ دادهٔ برنامه قابل نوشتن نیست.")
        QMessageBox.critical(window, "Telemetry Studio", f"{message}\n\n{data_dir}")
        return 1
    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        server.host = "127.0.0.1:" + str(server.server_port)
        server.prefix = "/" + token_urlsafe(24) + "/"
        server.sessions = Sessions(data_dir)
        server.archive = ArchiveSync(server.sessions)
        server.live = LiveTiming()
        server.archive.start()
        Thread(target=server.serve_forever, daemon=True).start()
        origin = "http://" + server.host + server.prefix
        view = QWebEngineView(window)
        profile = QWebEngineProfile(app) if portable else None
        page = TelemetryPage(origin, view, profile)
        view.setPage(page)
        enable_full_screen(window, page)
        page.profile().downloadRequested.connect(lambda download: save_download(download, window, server.sessions.language()))
        live_windows = {}

        def open_live_window(panel):
            if panel not in live_windows:
                live_windows[panel] = LiveWindow(window, origin, page.profile(), data_dir, panel)
            live_window = live_windows[panel]
            live_window.show()
            live_window.raise_()
            live_window.activateWindow()

        updates = Updates(window, server.sessions, VERSION)
        layout = QSettings(str(data_dir / "layout.ini"), QSettings.Format.IniFormat)

        def action(route):
            if route == "updates":
                updates.check(True)
                return
            english = server.sessions.language() == "en"
            if route == "layout-save":
                layout.clear()
                layout.setValue("main", window.saveGeometry())
                for panel, child in live_windows.items():
                    if child.isVisible():
                        layout.setValue("panels/" + (panel or "board"), child.saveGeometry())
                layout.sync()
                ok = layout.status() == QSettings.Status.NoError
                message = ("Layout saved" if english else "چیدمان ذخیره شد") if ok else (
                    "Could not save layout" if english else "ذخیرهٔ چیدمان انجام نشد")
            elif layout.contains("main"):
                window.restoreGeometry(layout.value("main"))
                for panel in ("", "map", "compare", "control"):
                    key = "panels/" + (panel or "board")
                    if layout.contains(key):
                        open_live_window(panel)
                        live_windows[panel].restoreGeometry(layout.value(key))
                    elif panel in live_windows:
                        live_windows[panel].close()
                message = "Layout restored" if english else "چیدمان بازیابی شد"
            else:
                message = "Save a layout first" if english else "ابتدا چیدمان را ذخیره کنید"
            page.runJavaScript("document.dispatchEvent(new CustomEvent('layout-result',{detail:" +
                               json.dumps(message) + "}))")

        def startup_check():
            if server.sessions.language():
                updates.check()
            else:
                QTimer.singleShot(2000, startup_check)

        QTimer.singleShot(3000, startup_check)
        page.action = action
        page.open_live_window = open_live_window
        window.setCentralWidget(view)
        bind_chart_zoom(window, page)
        view.load(QUrl(origin))
        window.show()
        try:
            return app.exec()
        finally:
            for live_window in live_windows.values():
                if live_window.isVisible():
                    live_window.save_location()
            server.live.stop()
            server.archive.stop()
            server.shutdown()


def place_on_left_screen(window, app):
    primary = app.primaryScreen().geometry()
    candidates = [screen for screen in app.screens() if screen.geometry().right() < primary.left()]
    if not candidates:
        return False
    screen = max(candidates, key=lambda item: item.geometry().right())
    area = screen.availableGeometry()
    window.winId()
    window.windowHandle().setScreen(screen)
    window.setGeometry(area.x() + 18, area.y() + 24, min(1410, area.width() - 36), min(1280, area.height() - 48))
    return True


if __name__ == "__main__":
    sys.exit(main())
