import hashlib
import json
import math
import re
from contextlib import contextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
from time import monotonic
from uuid import uuid4

from openf1 import discover, fetch_circuit, fetch_lap, fetch_track, session_index, stored_corners, track_conditions


KEY = re.compile(r"[a-z0-9-]{1,64}")
DRIVER = re.compile(r"[A-Z]{3}")
TOKEN = re.compile(r"[a-f0-9-]{32,36}")
FIRST_SEASON = 2026


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
        try:
            stream.write(data)
            stream.close()
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)


def numeric(values, length):
    return isinstance(values, list) and len(values) == length and all(
        type(value) in (int, float) and math.isfinite(value) for value in values
    )


def split_session(data):
    if data["version"] != 1 or not KEY.fullmatch(data["key"]):
        raise ValueError("Unsupported session")
    if type(data["year"]) is not int or type(data["round"]) is not int:
        raise ValueError("Invalid year or round")
    if not all(isinstance(data[field], str) and data[field] for field in ("event", "session")):
        raise ValueError("Invalid event or session")
    track = data["track"]
    if not isinstance(track, list) or (track and (len(track) != 301 or not all(
            numeric(point, 2) and max(map(abs, point)) <= 1 for point in track))):
        raise ValueError("Invalid track")
    drivers = {}
    laps = {}
    for lap in data["laps"]:
        code, number, seconds = lap["driver"], lap["number"], lap["time"]
        samples, sectors, compound = lap["samples"], lap["sectors"], lap["compound"]
        if not DRIVER.fullmatch(code) or type(number) is not int or not 1 <= number <= 300:
            raise ValueError("Invalid lap identity")
        name = f"{code}-{number}.json"
        if name in laps or not numeric([seconds], 1) or seconds <= 0 or not isinstance(compound, str):
            raise ValueError("Invalid lap metadata")
        if not numeric(sectors, 3) or len(samples) != 301:
            raise ValueError("Invalid samples or sectors")
        previous = -1
        for sample in samples:
            if (len(sample) not in (6, 7) or not numeric(sample[:6], 6) or sample[0] < previous
                    or (len(sample) == 7 and sample[6] is not None and not numeric(sample[6:], 1))):
                raise ValueError("Invalid lap sample")
            previous = sample[0]
        drivers.setdefault(code, []).append({"number": number, "time": seconds, "compound": compound,
                                             "age": lap.get("age"), "stint": lap.get("stint"), "flag": lap.get("flag")})
        laps[name] = {"samples": samples, "sectors": sectors}
    if not drivers:
        raise ValueError("No comparable laps")
    for driver_laps in drivers.values():
        driver_laps.sort(key=lambda lap: lap["time"])
    meta = {field: data[field] for field in ("year", "round", "event", "session")}
    meta.update(track=track, drivers=dict(sorted(drivers.items())), roster=data.get("roster") or {},
                circuitKey=data.get("circuitKey"), circuit=data.get("circuit"), corners=data.get("corners") or [],
                source="OpenF1" if data.get("source") == "OpenF1" else "FastF1")
    return meta, laps


class Sessions:
    def __init__(self, data_dir, catalog_seed=None):
        self.data_dir = data_dir
        self.catalog_lock = Lock()
        self.prepare_lock = Lock()
        self.preparing = {}
        self.user_lock = Lock()
        self.canceled = {}
        self.online = {}
        self.session_steps = {}
        self.active_data = {}
        self.seed = {}
        if catalog_seed is not None:
            try:
                self.seed = {key: meta for key, meta in json.loads(catalog_seed.read_bytes()).items()
                             if meta["year"] >= FIRST_SEASON}
            except (OSError, ValueError):
                pass
        self.local = {}
        for path in sorted((data_dir / "imports").glob("*.json")):
            try:
                self.local.update({key: item for key, item in self.read_session(path.read_bytes()).items()
                                   if item[0]["year"] >= FIRST_SEASON})
            except (ValueError, KeyError, TypeError, OSError, OverflowError):
                continue

    @staticmethod
    def read_session(raw):
        data = json.loads(raw)
        meta, laps = split_session(data)
        key = "local-" + data["key"] + "-" + hashlib.sha256(raw).hexdigest()[:12]
        meta["url"] = "laps/" + key
        return {key: (meta, laps)}

    def refresh(self, year):
        if year < FIRST_SEASON:
            raise ValueError("Unsupported season")
        catalog = discover(year)

        with self.catalog_lock:
            cached = self.online_catalog()
            cached = {k: v for k, v in cached.items() if v["year"] != year}
            cached.update(catalog)
            atomic_write(self.data_dir / "catalog.json", json.dumps(cached).encode())
        return year

    def online_catalog(self):
        try:
            cached = json.loads((self.data_dir / "catalog.json").read_bytes())
        except (OSError, ValueError):
            cached = {}
        entries = dict(self.seed)
        if isinstance(cached, dict):
            for key, meta in cached.items():
                if isinstance(meta, dict) and re.fullmatch(r"openf1-[0-9]+", key):
                    entries[key] = {**entries.get(key, {}), **meta}
        return {key: meta for key, meta in entries.items()
                if type(meta.get("year")) is int and meta["year"] >= FIRST_SEASON}

    def catalog(self):
        local_catalog = {key: {**meta, "legacy": True} for key, (meta, _) in self.local.items()}
        online = self.online_catalog()
        return {"catalog": {**online, **local_catalog}}

    def cancel_batch(self, token):
        if not TOKEN.fullmatch(token):
            raise ValueError("Invalid download batch")
        now = monotonic()
        with self.user_lock:
            self.canceled = {key: until for key, until in self.canceled.items() if until > now}
            self.canceled[token] = now + 300

    def check_batch(self, token):
        if token:
            with self.user_lock:
                if self.canceled.get(token, 0) > monotonic():
                    raise InterruptedError("Download canceled")

    def workspaces(self):
        path = self.data_dir / "comparisons.json"
        try:
            raw = path.read_bytes()
        except FileNotFoundError:
            return {}
        try:
            return self.parse_workspaces(raw)
        except (ValueError, RecursionError):
            # Never replace a damaged library unless a known-good backup exists.
            saved = self.parse_workspaces(path.with_suffix(".bak").read_bytes())
            atomic_write(path.with_suffix(".damaged"), raw)
            return saved

    @staticmethod
    def parse_workspaces(raw):
        items = json.loads(raw)
        if not isinstance(items, dict) or any(
            not isinstance(item, dict) or not isinstance(item.get("state"), dict)
            or not isinstance(item.get("name"), str) for item in items.values()
        ):
            raise ValueError("Invalid comparison library")
        return items

    def write_workspaces(self, saved):
        raw = json.dumps(saved, ensure_ascii=False).encode()
        atomic_write(self.data_dir / "comparisons.json", raw)
        atomic_write(self.data_dir / "comparisons.bak", raw)

    def pins(self, numbers=None):
        path = self.data_dir / "live-pins.json"
        with self.user_lock:
            if numbers is None:
                try:
                    numbers = json.loads(path.read_bytes())
                except (OSError, ValueError):
                    return []
                write = False
            else:
                write = True
            if not isinstance(numbers, list) or len(numbers) > 100 or any(
                not isinstance(item, str) or not re.fullmatch(r"[0-9]{1,3}", item) for item in numbers
            ):
                raise ValueError("Invalid driver numbers")
            if write:
                atomic_write(path, json.dumps(numbers).encode())
            return numbers

    def language(self):
        try:
            value = (self.data_dir / "language.txt").read_text(encoding="ascii").strip()
        except (OSError, UnicodeError):
            return None
        return value if value in ("fa", "en") else None

    def set_language(self, value):
        if value not in ("fa", "en"):
            raise ValueError("Unsupported language")
        with self.user_lock:
            atomic_write(self.data_dir / "language.txt", value.encode("ascii"))

    def save_workspace(self, data):
        name, state = data["name"].strip(), data["state"]
        if not 1 <= len(name) <= 80 or not isinstance(state, dict):
            raise ValueError("Invalid comparison")
        with self.user_lock:
            saved = self.workspaces()
            key = uuid4().hex
            saved[key] = {"name": name, "state": state}
            self.write_workspaces(saved)
        return key

    def remove_workspace(self, key):
        with self.user_lock:
            saved = self.workspaces()
            del saved[key]
            self.write_workspaces(saved)

    @contextmanager
    def claim(self, key):
        with self.prepare_lock:
            lock, count = self.preparing.get(key, (Lock(), 0))
            self.preparing[key] = lock, count + 1
        try:
            with lock:
                yield
        finally:
            with self.prepare_lock:
                _, count = self.preparing[key]
                if count == 1:
                    del self.preparing[key]
                else:
                    self.preparing[key] = lock, count - 1

    def current_data(self, key, fetch, cancel=None):
        with self.claim(key):
            if cancel:
                cancel()
            with self.prepare_lock:
                if key in self.active_data:
                    return self.active_data[key]
            data = fetch()
            if cancel:
                cancel()
            if data:
                with self.prepare_lock:
                    if len(self.active_data) >= 160:
                        self.active_data.pop(next(iter(self.active_data)))
                    self.active_data[key] = data
            return data

    def session_progress(self, key):
        with self.prepare_lock:
            return {"completed": 3 if key in self.online else self.session_steps.get(key, 0)}

    def online_session(self, key, batch=""):
        cancel = lambda: self.check_batch(batch)
        with self.claim(key):
            cancel()
            with self.prepare_lock:
                if key in self.online:
                    return self.online[key]
            meta = self.online_catalog()[key]
            def report(completed):
                cancel()
                with self.prepare_lock:
                    self.session_steps[key] = completed
            try:
                prepared = session_index(key, meta, progress=report, cancel=cancel)
            finally:
                with self.prepare_lock:
                    self.session_steps.pop(key, None)
            prepared[0]["url"] = "online/" + key
            with self.prepare_lock:
                if len(self.online) >= 3:
                    self.online.pop(next(iter(self.online)))
                self.online[key] = prepared
            return prepared

    def online_lap(self, key, name, batch=""):
        cancel = lambda: self.check_batch(batch)
        cancel()
        _, laps = self.online_session(key)
        row = laps[name]
        return self.current_data(("lap", key, name), lambda: fetch_lap(row, cancel), cancel)

    def conditions(self, key, batch=""):
        cancel = lambda: self.check_batch(batch)
        cancel()
        _, laps = self.online_session(key)
        return self.current_data(("flags", key), lambda: track_conditions(int(key.removeprefix("openf1-")), laps, cancel), cancel)

    def geometry(self, circuit, year):
        if not circuit or not year:
            return {}
        try:
            return self.current_data(("geometry", circuit, year), lambda: fetch_circuit(circuit, year))
        except (OSError, ValueError, TypeError, KeyError):
            return {}

    def track(self, key, name, batch=""):
        local = self.local.get(key)
        meta, laps = local if local else self.online_session(key)
        info = self.online_catalog().get(key, meta)
        if not meta.get("onDemand"):
            corners = meta.get("corners", [])
            if meta["track"] and not corners:
                corners = stored_corners(meta["track"], self.geometry(info.get("circuitKey"), info["year"]))
            return {"points": meta["track"], "corners": corners}
        row = laps[name]
        cancel = lambda: self.check_batch(batch)

        def create():
            geometry = self.geometry(info.get("circuitKey"), info["year"])
            points = fetch_track(row, self.online_lap(key, name, batch), geometry.get("markers", ()), cancel)
            return points if points["points"] else {}

        return self.current_data(("track", key), create, cancel)
