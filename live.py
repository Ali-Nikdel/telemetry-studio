"""Anonymous F1 timing feed. One connection for all desktop views."""

import base64
import binascii
import json
import math
import time
import zlib
from collections import deque
from openf1 import timestamp
from http.cookiejar import CookieJar
from threading import Event, Lock, Thread
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import HTTPCookieProcessor, Request, build_opener

import websocket


HOST = "livetiming.formula1.com"
TOPICS = ["Heartbeat", "SessionInfo", "SessionStatus", "TrackStatus", "DriverList",
          "TimingData", "TimingAppData", "LapCount", "ExtrapolatedClock",
          "RaceControlMessages", "WeatherData", "Position.z", "CarData.z"]
SEPARATOR = "\x1e"
MAX_DELAY = 1800
COMPRESSED = {"Position.z": ("Position", "Entries"), "CarData.z": ("Entries", "Cars")}


def decode_samples(topic, payload, stamp):
    entries, cars = COMPRESSED[topic]
    if not isinstance(payload, str) or len(payload) > 1024 * 1024:
        return {}
    try:
        decoder = zlib.decompressobj(-zlib.MAX_WBITS)
        raw = decoder.decompress(base64.b64decode(payload, validate=True), 2 * 1024 * 1024)
        if not decoder.eof:
            return {}
        decoded = json.loads(raw)
    except (ValueError, binascii.Error, zlib.error):
        return {}
    latest = {}
    for frame in records(decoded.get(entries) if isinstance(decoded, dict) else None):
        if not isinstance(frame, dict) or not isinstance(frame.get(cars), dict):
            continue
        when = source_time(frame.get("Timestamp") or frame.get("Utc")) or source_time(stamp)
        if when is None:
            continue
        for driver, sample in frame[cars].items():
            if not driver.isdecimal() or not isinstance(sample, dict):
                continue
            if driver in latest and latest[driver]["at"] > when:
                continue
            if topic == "Position.z":
                x, y = sample.get("X"), sample.get("Y")
                if all(isinstance(value, (int, float)) and math.isfinite(value) for value in (x, y)):
                    latest[driver] = {"at": when, "x": x, "y": y}
            else:
                channels = sample.get("Channels")
                if isinstance(channels, dict):
                    latest[driver] = {"at": when, **{
                        key: channels.get(code) for key, code in
                        (("speed", "2"), ("gear", "3"), ("throttle", "5"), ("brake", "4"), ("rpm", "0"))
                    }}
    return latest


def merge(previous, update):
    if not isinstance(update, dict):
        return update
    if isinstance(previous, list):
        previous = {str(index): value for index, value in enumerate(previous)}
    result = dict(previous) if isinstance(previous, dict) else {}
    for key, value in update.items():
        if key != "_kf":
            result[key] = merge(result.get(key), value)
    return result


def records(value):
    if isinstance(value, dict):
        return [value[key] for key in sorted(value, key=lambda key: int(key) if key.isdecimal() else -1)
                if key.isdecimal()]
    return value if isinstance(value, list) else ()


def indexed_record(values, index):
    if isinstance(values, dict):
        record = values.get(str(index))
    elif isinstance(values, list) and 0 <= index < len(values):
        record = values[index]
    else:
        record = None
    return record if isinstance(record, dict) else {}


def sector_values(sectors):
    result = []
    for index in range(3):
        sector = indexed_record(sectors, index)
        value = sector.get("Value")
        previous = None if value else sector.get("PreviousValue")
        result.append({
            "Value": value or previous or None,
            "Previous": bool(previous),
            "OverallFastest": bool(value and sector.get("OverallFastest")),
            "PersonalFastest": bool(value and sector.get("PersonalFastest")),
        })
    return result


def source_time(stamp):
    if not isinstance(stamp, str):
        return None
    try:
        return timestamp(stamp)
    except (ValueError, OverflowError, OSError):
        return None


def compact(state, current=None):
    current = time.time() if current is None else current
    timing = state.get("TimingData", {})
    drivers = state.get("DriverList", {})
    tyres = state.get("TimingAppData", {}).get("Lines", {})
    lines = timing.get("Lines", {})
    session = state.get("SessionInfo", {})
    phase = timing.get("SessionPart")
    phase_index = phase - 1 if isinstance(phase, int) and 1 <= phase <= 3 else None
    is_qualifying = session.get("Name") in {"Qualifying", "Sprint Qualifying", "Sprint Shootout"}
    rows = []
    for number in dict.fromkeys([*drivers, *lines]):
        meta = drivers.get(number, {})
        line = lines.get(number, {})
        if not number.isdecimal() or not isinstance(meta, dict) or not isinstance(line, dict):
            continue
        stints = [item for item in records(tyres.get(number, {}).get("Stints")) if isinstance(item, dict)]
        tyre = stints[-1] if stints else {}
        stats = indexed_record(line.get("Stats"), phase_index) if phase_index is not None else {}
        interval = (line.get("IntervalToPositionAhead") or {}).get("Value")
        gap = line.get("GapToLeader")
        if is_qualifying:
            gap = stats.get("TimeDiffToFastest") or line.get("TimeDiffToFastest") or gap
            interval = (stats.get("TimeDifftoPositionAhead") or stats.get("TimeDiffToPositionAhead")
                        or line.get("TimeDifftoPositionAhead") or line.get("TimeDiffToPositionAhead") or interval)
        else:
            gap = gap or line.get("TimeDiffToFastest")
            interval = interval or line.get("TimeDifftoPositionAhead") or line.get("TimeDiffToPositionAhead")
        rows.append({
            "number": number, "name": meta.get("BroadcastName") or meta.get("FullName"),
            "code": meta.get("Tla"), "color": meta.get("TeamColour"),
            "position": line.get("Position") or line.get("Line"),
            "gap": gap or None, "interval": interval or None,
            "last": line.get("LastLapTime") or {}, "best": (line.get("BestLapTime") or {}).get("Value"),
            "sectors": sector_values(line.get("Sectors")),
            "compound": tyre.get("Compound"), "tyreAge": tyre.get("TotalLaps"),
            "pit": line.get("InPit"), "out": line.get("PitOut"),
            "retired": line.get("Retired"), "stopped": line.get("Stopped"),
            "knockedOut": line.get("KnockedOut"),
            "speeds": {key: speed.get("Value") for key, speed in (line.get("Speeds") or {}).items()
                       if isinstance(speed, dict)},
            "telemetry": recent_sample(state.get("CarData.z", {}).get(number), current),
        })
    messages = [item for item in records(state.get("RaceControlMessages", {}).get("Messages"))
                if isinstance(item, dict) and item.get("Message")]
    messages.sort(key=lambda item: item.get("Utc") or "", reverse=True)
    meeting = session.get("Meeting") or {}
    return {
        "event": meeting.get("Name"), "session": session.get("Name"),
        "key": session.get("Key"), "circuit": (meeting.get("Circuit") or {}).get("Key"),
        "year": (session.get("StartDate") or "")[:4],
        "stage": timing.get("SessionPart"), "status": state.get("SessionStatus", {}).get("Status"),
        "track": state.get("TrackStatus", {}).get("Status"), "clock": state.get("ExtrapolatedClock", {}),
        "laps": state.get("LapCount", {}), "rows": rows, "messages": messages[:40],
        "weather": state.get("WeatherData", {}),
        "positions": {number: position for number, sample in state.get("Position.z", {}).items()
                      if (position := recent_sample(sample, current))},
    }


def recent_sample(sample, current):
    return sample if sample and -10 <= current - sample["at"] <= 20 else None


def open_socket():
    url = f"https://{HOST}/signalrcore/negotiate"
    cookies = CookieJar()
    http = build_opener(HTTPCookieProcessor(cookies))
    headers = {"User-Agent": "TelemetryStudio"}
    try:
        with http.open(Request(url, method="OPTIONS", headers=headers), timeout=5):
            pass
    except HTTPError:
        # Some edge servers return 405 and still set the affinity cookie.
        pass
    with http.open(Request(url + "?negotiateVersion=1", data=b"", headers=headers), timeout=8) as response:
        body = json.load(response)
    token = body.get("connectionToken") or body.get("connectionId")
    if not isinstance(token, str) or not token:
        raise ValueError("Missing connection token")
    cookie_request = Request(f"https://{HOST}/signalrcore")
    cookies.add_cookie_header(cookie_request)
    return websocket.create_connection(
        f"wss://{HOST}/signalrcore?id={quote(token, safe='')}", timeout=8,
        header=headers, cookie=cookie_request.get_header("Cookie"), suppress_origin=True,
    )


class LiveTiming:
    def __init__(self):
        self.lock = Lock()
        self.cancel = Event()
        self.cancel.set()
        self.status = "idle"
        self.state = {}
        self.paused_frame = None
        self.history = deque(maxlen=MAX_DELAY + 5)
        self.last = None
        self.source = None
        self.received = None
        self.stamps = {}
        self.session = None

    def start(self):
        with self.lock:
            if not self.cancel.is_set():
                return
            self.cancel = Event()
            self.status = "connecting"
            Thread(target=self.run, args=(self.cancel,), daemon=True).start()

    def stop(self):
        with self.lock:
            self.cancel.set()
            self.status = "idle"
            self.state.clear()
            self.history.clear()
            self.paused_frame = None
            self.stamps.clear()
            self.last = self.source = self.received = self.session = None

    def mark_received(self, source):
        self.received = time.monotonic()
        if source is not None and (self.source is None or source >= self.source):
            self.source = source
            self.last = time.time()

    def receive(self, cancel, changes, stamp=None, snapshot=False):
        source = source_time(stamp)
        decoded = {topic: decode_samples(topic, changes[topic], stamp) for topic in COMPRESSED if topic in changes}
        with self.lock:
            if cancel.is_set():
                return
            info = changes.get("SessionInfo", {})
            session = info.get("Key")
            if session and session != self.session and (source is None or source >= self.stamps.get("SessionInfo", 0)):
                self.state.clear()
                self.history.clear()
                self.paused_frame = None
                self.stamps.clear()
                self.last = self.source = self.received = None
                self.session = session
            if snapshot:
                self.state.clear()
                self.stamps.clear()
            for topic, value in changes.items():
                if topic in decoded:
                    prior = self.state.get(topic, {})
                    current = {number: sample for number, sample in decoded[topic].items()
                               if number not in prior or sample["at"] >= prior[number]["at"]}
                    if current:
                        self.state[topic] = {**prior, **current}
                        self.mark_received(source)
                    continue
                if topic not in TOPICS or not isinstance(value, dict):
                    continue
                if source is not None and source < self.stamps.get(topic, 0):
                    continue
                if source is not None:
                    self.stamps[topic] = source
                self.state[topic] = merge(self.state.get(topic), value)
                if topic != "Heartbeat":
                    self.mark_received(source)
            self.status = "connected"

    def sample(self, now):
        if not self.received or not self.state or (self.history and now - self.history[-1][0] < 1):
            return
        start = self.state.get("SessionInfo", {}).get("StartDate", "")
        if not isinstance(start, str) or not start[:4].isdigit() or int(start[:4]) < 2026:
            return
        captured_at = time.time() - (time.monotonic() - now)
        self.history.append((now, captured_at, compact(self.state, captured_at)))
        while self.history and now - self.history[0][0] > MAX_DELAY + 3:
            self.history.popleft()

    def view(self, delay, cursor=None):
        now = time.monotonic()
        with self.lock:
            status = self.status
            if cursor is None:
                frame = next((entry for entry in reversed(self.history) if entry[0] <= now - delay), None)
            elif self.paused_frame and self.paused_frame[0] == cursor:
                frame = self.paused_frame[1]
            else:
                frame = next((entry for entry in reversed(self.history) if entry[1] <= cursor),
                             self.history[0] if self.history else None)
                if frame:
                    self.paused_frame = (cursor, frame)
            if status == "connected":
                if not self.history:
                    status = "waiting"
                elif not frame:
                    status = "buffering"
                elif frame[2]["status"] in {"Finished", "Finalised", "Ends"}:
                    status = "finished"
                elif not self.last or frame[2]["status"] in {"Inactive", "NotStarted", None}:
                    status = "waiting"
                elif now - self.received > 75:
                    status = "stale"
                else:
                    status = "live"
            available = min(MAX_DELAY, max(0, now - self.history[0][0])) if self.history else 0
            return {"age": max(0, now - self.received) if self.received else None,
                    "latency": self.last - self.source if self.last and self.source else None,
                    "status": status, "last": self.last, "source": self.source, "at": frame[1] if frame else None,
                    "available": int(available),
                    "data": frame[2] if frame else {}}

    def run(self, cancel):
        wait = 2
        while not cancel.is_set():
            started = time.monotonic()
            try:
                self.stream(cancel)
                return
            except (OSError, ValueError, TypeError, AttributeError, RecursionError,
                    websocket.WebSocketException) as error:
                code = error.code if isinstance(error, HTTPError) else getattr(error, "status_code", None)
                status = {401: "auth", 403: "refused", 429: "limited"}.get(code, "retry")
                with self.lock:
                    if cancel.is_set():
                        return
                    self.status = status
                    if code in {401, 403}:
                        cancel.set()
                        return
                if time.monotonic() - started > 60:
                    wait = 2
                if cancel.wait(60 if code == 429 else wait):
                    return
                wait = min(wait * 2, 60)

    def stream(self, cancel):
        socket = open_socket()
        try:
            socket.settimeout(1)
            socket.send(json.dumps({"protocol": "json", "version": 1}) + SEPARATOR)
            last_frame = last_ping = time.monotonic()
            deadline = last_frame + 15
            handshake = subscribed = False
            pending = deque(maxlen=1000)
            while not cancel.is_set():
                now = time.monotonic()
                if now - last_frame > 45 or (not subscribed and now > deadline):
                    raise TimeoutError("SignalR timed out")
                if handshake and now - last_ping >= 10:
                    socket.send('{"type":6}' + SEPARATOR)
                    last_ping = now
                if subscribed:
                    with self.lock:
                        if not cancel.is_set():
                            self.sample(now)
                try:
                    raw = socket.recv()
                except websocket.WebSocketTimeoutException:
                    continue
                if not raw:
                    raise ConnectionError("SignalR closed")
                last_frame = time.monotonic()
                for part in raw.split(SEPARATOR):
                    if not part:
                        continue
                    message = json.loads(part)
                    if not handshake:
                        if message.get("error"):
                            raise ConnectionError("SignalR handshake refused")
                        socket.send(json.dumps({"type": 1, "invocationId": "1", "target": "Subscribe",
                                                "arguments": [TOPICS]}) + SEPARATOR)
                        handshake = True
                    elif message.get("type") == 7:
                        raise ConnectionError("SignalR closed")
                    elif message.get("type") == 3 and message.get("invocationId") == "1":
                        result = message.get("result")
                        if message.get("error") or not isinstance(result, dict):
                            raise ConnectionError("SignalR subscription failed")
                        self.receive(cancel, result, snapshot=True)
                        subscribed = True
                        for topic, data, stamp in pending:
                            self.receive(cancel, {topic: data}, stamp)
                        pending.clear()
                    elif message.get("type") == 1 and str(message.get("target", "")).lower() == "feed":
                        arguments = message.get("arguments", [])
                        if len(arguments) != 3 or not isinstance(arguments[0], str):
                            continue
                        topic, data, stamp = arguments
                        if subscribed:
                            self.receive(cancel, {topic: data}, stamp)
                        else:
                            pending.append((topic, data, stamp))
        finally:
            socket.shutdown()


if __name__ == "__main__":
    feed = LiveTiming()
    feed.start()
    for _ in range(25):
        time.sleep(1)
        view = feed.view(0)
        print(view["status"], view["data"].get("session"), len(view["data"].get("rows", [])),
              view["last"], flush=True)
    feed.stop()
