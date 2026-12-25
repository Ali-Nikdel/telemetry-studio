import hashlib
import io
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
import unittest
from unittest.mock import patch

from live import LiveTiming, MAX_DELAY
from openf1 import track_conditions
from store import Sessions
from test_live import SNAPSHOT, STAMP
from updater import download, release_info, REPO


class StorageTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)
        self.store = Sessions(self.path)

    def test_season_replacement_and_empty_offseason(self):
        first = {"openf1-1": {"year": 2026}, "openf1-2": {"year": 2026}}
        with patch("store.discover", side_effect=[first, {}, {"openf1-2": {"year": 2026}}]):
            self.store.refresh(2026)
            self.store.refresh(2027)
            self.assertEqual(self.store.online_catalog(), first)
            self.store.refresh(2026)
            self.assertEqual(list(self.store.online_catalog()), ["openf1-2"])

    def test_corruption_without_backup_blocks_write(self):
        file = self.path / "comparisons.json"
        file.write_bytes(b"{bad")
        with self.assertRaises(OSError):
            self.store.save_workspace({"name": "new", "state": {}})
        self.assertEqual(file.read_bytes(), b"{bad")

    def test_recover_library(self):
        key = self.store.save_workspace({"name": "first", "state": {}})
        (self.path / "comparisons.json").write_bytes(b"[]")
        self.store.save_workspace({"name": "second", "state": {}})
        self.assertIn(key, self.store.workspaces())
        self.assertEqual((self.path / "comparisons.damaged").read_bytes(), b"[]")
        self.store.remove_workspace(key)
        self.assertNotIn(key, self.store.workspaces())

    def test_driver_preferences(self):
        self.store.pins(["44", "4"])
        self.assertEqual(Sessions(self.path).pins(), ["44", "4"])
        with self.assertRaises(ValueError):
            self.store.pins(["?"])

    def test_overlapping_flags(self):
        def flag(second, scope, value, sector=None):
            return dict(date=f"2026-03-01T12:00:{second:02}Z", scope=scope, flag=value, sector=sector)
        rows = [flag(0, "Track", "GREEN"), flag(5, "Sector", "DOUBLE YELLOW", 1),
                flag(10, "Sector", "YELLOW", 2), flag(15, "Sector", "CLEAR", 1),
                flag(25, "Sector", "GREEN", 2)]
        laps = {i: dict(date_start=f"2026-03-01T12:00:{i:02}Z", lap_duration=9) for i in [0, 15, 25]}
        with patch("openf1.fetch", return_value=rows):
            self.assertEqual(track_conditions(1, laps), {0: "restricted", 15: "restricted", 25: "green"})


class ReplayTests(unittest.TestCase):
    def test_pause_past_thirty_minutes(self):
        live = LiveTiming()
        live.receive(Event(), SNAPSHOT, STAMP)
        self.assertEqual(MAX_DELAY, 1800)
        live.sample(1)
        initial = live.view(0)["at"]
        live.view(0, initial)
        for i in range(2, 1830):
            live.sample(i)
        self.assertGreater(live.history[0][1], initial)
        self.assertEqual(live.view(0, initial)["at"], initial)
        live.stop()
        self.assertIsNone(live.view(0, initial)["at"])

    def test_feed_timestamp_precision(self):
        from live import source_time
        self.assertEqual(source_time("2026-03-01T12:00:00.1234567Z"), source_time("2026-03-01T12:00:00.123456Z"))
        self.assertEqual(source_time("2026-03-01T12:00:00.1Z"), source_time("2026-03-01T12:00:00.100Z"))

    def test_latency(self):
        live = LiveTiming()
        live.receive(Event(), SNAPSHOT, STAMP)
        self.assertAlmostEqual(live.view(0)["latency"], live.last - live.source)


class UpdateTests(unittest.TestCase):
    def setUp(self):
        name = "TelemetryStudio-1.10.0-Windows-x64-Setup.exe"
        self.asset = dict(name=name, size=4, digest="sha256:" + hashlib.sha256(b"test").hexdigest(),
                          browser_download_url=f"https://github.com/{REPO}/releases/download/v1.10.0/{name}")
        self.release = dict(tag_name="v1.10.0", assets=[self.asset])

    def test_numeric_version_and_prerelease(self):
        self.assertTrue(release_info(self.release, "1.9.0"))
        self.assertIsNone(release_info(self.release, "1.10.0"))
        self.assertIsNone(release_info(self.release, "2.0.0"))
        self.assertIsNone(release_info(dict(self.release, prerelease=True), "1.9.0"))

    def test_reject_unexpected_host(self):
        self.asset["browser_download_url"] = "https://example.org/setup.exe"
        with self.assertRaises(ValueError):
            release_info(self.release, "1.7.0")

    def test_download_verification_and_cancellation(self):
        info = release_info(self.release, "1.7.0")
        cancel = Event()
        with TemporaryDirectory() as folder:
            for payload in (b"fake", b"tes", b"too long"):
                with patch("updater.request", return_value=io.BytesIO(payload)), self.assertRaises(ValueError):
                    download(info, Path(folder), lambda n: None, cancel)
            cancel.set()
            with patch("updater.request", return_value=io.BytesIO(b"test")), self.assertRaises(InterruptedError):
                download(info, Path(folder), lambda n: None, cancel)
            self.assertEqual(list(Path(folder).iterdir()), [])
            cancel.clear()
            with patch("updater.request", return_value=io.BytesIO(b"test")):
                self.assertEqual(download(info, Path(folder), lambda n: None, cancel).read_bytes(), b"test")
