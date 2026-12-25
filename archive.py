from datetime import datetime, timezone
from threading import Event, Lock, Thread
from time import monotonic
from openf1 import InvalidAccessToken, LiveAccessRestricted
from store import FIRST_SEASON


CATALOG_INTERVAL = 60 * 60
RETRY_INTERVAL = 30
SOURCE_ERRORS = (OSError, ValueError, KeyError, TypeError, AttributeError, OverflowError)


class ArchiveSync:
    def __init__(self, sessions):
        self.sessions = sessions
        self.wake = Event()
        self.closed = Event()
        self.lock = Lock()
        self.discover_now = False
        self.phase = "catalog"
        self.detail = str(datetime.now(timezone.utc).year)
        self.catalog_due = {}
        self.startup = True

    def start(self):
        Thread(target=self.run, daemon=True, name="telemetry-archive").start()

    def stop(self):
        self.closed.set()
        self.wake.set()

    def refresh_now(self):
        with self.lock:
            self.discover_now = True
        self.wake.set()

    def state(self):
        with self.lock:
            return {"phase": self.phase, "detail": self.detail}

    def status(self, phase, detail=""):
        with self.lock:
            self.phase, self.detail = phase, detail

    def run(self):
        while not self.closed.is_set():
            self.wake.clear()
            with self.lock:
                if self.discover_now:
                    self.catalog_due.clear()
                    self.discover_now = False
            now = monotonic()
            year = datetime.now(timezone.utc).year
            if self.startup:
                existing = {item["year"] for item in self.sessions.online_catalog().values() if item.get("circuitKey")}
                self.catalog_due.update({season: now + 7 * 86400 for season in existing if season < year})
                self.startup = False
            for season in range(year, FIRST_SEASON - 1, -1):
                if self.closed.is_set():
                    return
                if self.catalog_due.get(season, 0) > now:
                    continue
                self.status("catalog", str(season))
                try:
                    self.sessions.refresh(season)
                except (LiveAccessRestricted, InvalidAccessToken) as error:
                    self.catalog_due[season] = monotonic() + 60
                    self.status("restricted" if isinstance(error, LiveAccessRestricted) else "unauthorized")
                    break
                except SOURCE_ERRORS:
                    self.catalog_due[season] = monotonic() + RETRY_INTERVAL
                    self.status("retry")
                else:
                    interval = CATALOG_INTERVAL if season == year else 7 * 86400
                    self.catalog_due[season] = monotonic() + interval

            if self.phase == "catalog":
                self.status("idle")
            self.wake.wait(30)
