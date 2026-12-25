from bisect import bisect_left, bisect_right
from collections import deque
from datetime import datetime, timezone
import gzip
import json
import math
import re
from threading import Lock
from time import monotonic, sleep
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


API = "https://api.openf1.org/v1/"
LENGTH = 301
SESSION_NAMES = {"Practice 1", "Practice 2", "Practice 3", "Qualifying", "Sprint Qualifying",
                 "Sprint Shootout", "Sprint", "Race"}
DRIVER_CODE = re.compile(r"[A-Z]{3}")
requests = deque()
rate_lock = Lock()
access_token = ""


class LiveAccessRestricted(PermissionError):
    pass


class InvalidAccessToken(PermissionError):
    pass


class NoSessionData(ValueError):
    pass


def set_access_token(token):
    global access_token
    access_token = token


def reserve_request():
    with rate_lock:
        now = monotonic()
        while requests and now - requests[0] >= 60:
            requests.popleft()
        ready = max(now, requests[-1] + 0.37 if requests else now)
        if len(requests) >= 30:
            ready = max(ready, requests.popleft() + 60.1)
        sleep(max(0, ready - now))
        requests.append(monotonic())


def fetch(endpoint, *, cancel=None, **query):
    url = API + endpoint + "?" + urlencode(query)
    for attempt in range(2):
        reserve_request()
        if cancel:
            cancel()
        try:
            headers = {"User-Agent": "Telemetry-Studio/1.4", "Accept-Encoding": "gzip"}
            token = access_token
            request = Request(url, headers=headers)
            if token:
                request.add_unredirected_header("Authorization", "Bearer " + token)
            with urlopen(request, timeout=25) as response:
                if response.headers.get("Content-Encoding") == "gzip":
                    with gzip.GzipFile(fileobj=response) as stream:
                        data = read_response(stream, cancel)
                else:
                    data = read_response(response, cancel)
            if len(data) > 25 * 1024 * 1024:
                raise ValueError("Unexpected OpenF1 response size")
            rows = json.loads(data)
            if not isinstance(rows, list):
                raise ValueError("Unexpected OpenF1 response")
            return rows
        except HTTPError as error:
            if error.code == 404:
                return []
            if error.code == 401:
                detail = error.read(2048).decode(errors="replace").lower()
                if not token and ("session in progress" in detail or "global api access" in detail):
                    raise LiveAccessRestricted("OpenF1 access temporarily restricted") from error
                raise InvalidAccessToken("OpenF1 rejected API credentials") from error
            if error.code != 429 or attempt:
                raise
            delay = error.headers.get("Retry-After", "")
            sleep(min(60, int(delay)) if delay.isdecimal() else 10)


def read_response(stream, cancel):
    if cancel is None:
        return stream.read(25 * 1024 * 1024 + 1)
    data = bytearray()
    while len(data) <= 25 * 1024 * 1024:
        cancel()
        chunk = stream.read(16384)
        if not chunk:
            break
        data.extend(chunk)
    cancel()
    return data


def timestamp(value):
    # Python 3.10 only accepts three or six fractional digits.
    value = re.sub(r"\.(\d+)", lambda match: "." + match[1][:6].ljust(6, "0"), value, count=1)
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return (parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)).timestamp()


def discover(year):
    meetings = sorted(fetch("meetings", year=year), key=lambda row: row["date_start"])
    events = {}
    for meeting in meetings:
        if not meeting.get("is_cancelled") and "grand prix" in meeting["meeting_name"].lower():
            events[meeting["meeting_key"]] = (len(events) + 1, meeting["meeting_name"], meeting)
    cutoff = datetime.now(timezone.utc).timestamp() - 30 * 60
    catalog = {}
    for session in fetch("sessions", year=year):
        event = events.get(session["meeting_key"])
        name = session["session_name"]
        if not event or name not in SESSION_NAMES or session.get("is_cancelled") or not session.get("date_end"):
            continue
        ended = timestamp(session["date_end"])
        if ended > cutoff:
            continue
        number = session["session_key"]
        key = f"openf1-{number}"
        catalog[key] = {"year": year, "round": event[0], "event": event[1], "session": name,
                        "circuit": session.get("circuit_short_name") or event[2].get("circuit_short_name"),
                        "circuitKey": session.get("circuit_key") or event[2].get("circuit_key"),
                        "location": event[2].get("location"), "started": ended, "source": "OpenF1",
                        "manifest": f"online/{key}/session.json"}
    return dict(sorted(catalog.items(), key=lambda pair: pair[1]["started"], reverse=True))


def timed(rows, columns):
    result = []
    for row in rows:
        values = [row.get(column) for column in columns]
        if row.get("date") and all(isinstance(value, (int, float)) and math.isfinite(value) for value in values):
            result.append((timestamp(row["date"]), *values, row.get("drs")))
    result.sort(key=lambda row: row[0])
    return [row[0] for row in result], result


def mix(a, b, ratio):
    return a + (b - a) * ratio


def interpolate(times, rows, point, columns):
    right = max(1, min(len(times) - 1, bisect_right(times, point)))
    a, b = rows[right - 1], rows[right]
    ratio = min(1, max(0, (point - a[0]) / (b[0] - a[0]))) if b[0] > a[0] else 0
    return tuple(mix(a[i], b[i], ratio) for i in columns) + (a,)


def valid_lap(row):
    seconds = row.get("lap_duration")
    return (row.get("date_start") and not row.get("is_pit_out_lap") and isinstance(seconds, (int, float))
            and 30 <= seconds <= 240)


def convert_lap(times, rows, lap):
    start = timestamp(lap["date_start"])
    finish = start + lap["lap_duration"]
    first, last = bisect_left(times, start), bisect_left(times, finish)
    if (first < 1 or last >= len(times) or last - first < 75 or times[first] - times[first - 1] > 1.4
            or times[last] - times[last - 1] > 1.4):
        return None

    def edge(point):
        speed, throttle, rpm, previous = interpolate(times, rows, point, (1, 2, 5))
        return (point, speed, throttle, previous[3], previous[4], rpm, previous[6])

    trace = [edge(start), *rows[bisect_right(times, start):last], edge(finish)]
    distance = [0.0]
    for a, b in zip(trace, trace[1:]):
        gap = b[0] - a[0]
        if gap > 1.4:
            return None
        distance.append(distance[-1] + gap * max(0, a[1] + b[1]) / 7.2)
    if not 2200 <= distance[-1] <= 8500:
        return None

    samples = []
    for index in range(LENGTH):
        target = distance[-1] * index / (LENGTH - 1)
        right = max(1, min(len(trace) - 1, bisect_right(distance, target)))
        a, b = trace[right - 1], trace[right]
        span = distance[right] - distance[right - 1]
        ratio = (target - distance[right - 1]) / span if span else 0
        step = b if ratio >= 1 else a
        elapsed = lap["lap_duration"] if index == LENGTH - 1 else mix(a[0], b[0], ratio) - start
        wing = step[6] if type(step[6]) is int else None
        samples.append([round(elapsed, 3), round(mix(a[1], b[1], ratio), 2), round(mix(a[2], b[2], ratio), 2),
                        int(step[3] > 0), int(step[4]), round(mix(a[5], b[5], ratio), 1), wing])
    return samples


def session_index(key, meta, *, progress=None, cancel=None):
    session = int(key.removeprefix("openf1-"))
    roster = {row["driver_number"]: row for row in fetch("drivers", session_key=session, cancel=cancel)
              if DRIVER_CODE.fullmatch(row.get("name_acronym") or "")}
    if progress:
        progress(1)
    tyres = {}
    try:
        stints = fetch("stints", session_key=session, cancel=cancel)
    except HTTPError as error:
        if error.code not in (500, 502, 503, 504):
            raise
        stints = []
    for stint in stints:
        for lap in range(max(1, stint.get("lap_start") or 1), min(300, stint.get("lap_end") or 0) + 1):
            age = stint.get("tyre_age_at_start")
            tyres[stint["driver_number"], lap] = {
                "compound": stint.get("compound") or "", "stint": stint.get("stint_number"),
                "age": age + lap - stint["lap_start"] + 1 if isinstance(age, int) and stint.get("lap_start") else None,
            }

    if progress:
        progress(2)
    drivers, laps = {}, {}
    for row in fetch("laps", session_key=session, cancel=cancel):
        number, lap_number = row["driver_number"], row["lap_number"]
        if number not in roster or not isinstance(lap_number, int) or not 1 <= lap_number <= 300 or not valid_lap(row):
            continue
        code = roster[number]["name_acronym"]
        name = f"{code}-{lap_number}.json"
        if name in laps:
            continue
        tyre = tyres.get((number, lap_number), {"compound": "", "stint": None, "age": None})
        laps[name] = {**row, **tyre}
        drivers.setdefault(code, []).append({"number": lap_number, "time": row["lap_duration"],
                                             **tyre})
    if not drivers:
        raise NoSessionData("No usable lap timings")
    for driver_laps in drivers.values():
        driver_laps.sort(key=lambda item: item["time"])
    fields = {field: meta[field] for field in ("year", "round", "event", "session", "source")}
    return {**fields, "drivers": dict(sorted(drivers.items())), "track": [], "onDemand": True,
            "roster": {driver["name_acronym"]: driver.get("full_name") or driver["name_acronym"]
                       for driver in roster.values()},
            "driverDetails": {driver["name_acronym"]: {"photo": driver.get("headshot_url"),
                               "team": driver.get("team_name"), "number": driver["driver_number"]}
                              for driver in roster.values()}}, laps


def track_conditions(session, laps, cancel=None):
    rows = fetch("race_control", session_key=session, cancel=cancel)
    changes = []
    sectors = set()
    track = None
    safety = False
    for row in sorted(rows, key=lambda item: item.get("date") or ""):
        if not row.get("date"):
            continue
        flag, scope = row.get("flag"), row.get("scope")
        message = (row.get("message") or "").upper()
        if row.get("category") == "SafetyCar":
            safety = not message.endswith("ENDED")
        elif scope == "Track" and flag in {"GREEN", "YELLOW", "DOUBLE YELLOW", "RED", "CHEQUERED"}:
            track = "green" if flag == "GREEN" else "restricted"
            if flag == "GREEN":
                sectors.clear()
        elif scope == "Sector" and flag in {"YELLOW", "DOUBLE YELLOW", "RED", "GREEN", "CLEAR"}:
            sector = str(row.get("sector"))
            if flag in {"GREEN", "CLEAR"}:
                sectors.discard(sector)
            else:
                sectors.add(sector)
        else:
            continue
        state = "restricted" if safety or sectors else track or "unknown"
        changes.append((timestamp(row["date"]), state))
    times = [item[0] for item in changes]
    result = {}
    for name, lap in laps.items():
        start = timestamp(lap["date_start"])
        end = start + lap["lap_duration"]
        before, after = bisect_right(times, start), bisect_left(times, end)
        states = [state for _, state in changes[max(0, before - 1):after]]
        result[name] = ("restricted" if "restricted" in states else
                        "green" if before and states and all(state == "green" for state in states) else "unknown")
    return result


def lap_window(endpoint, row, cancel=None):
    start = timestamp(row["date_start"])
    end = start + row["lap_duration"]

    def utc(seconds):
        return datetime.fromtimestamp(seconds, timezone.utc).isoformat(timespec="milliseconds")

    return fetch(endpoint, cancel=cancel, session_key=row["session_key"], driver_number=row["driver_number"],
                 **{"date>": utc(start - 2), "date<": utc(end + 2)})


def fetch_lap(row, cancel=None):
    times, rows = timed(lap_window("car_data", row, cancel), ("speed", "throttle", "brake", "n_gear", "rpm"))
    samples = convert_lap(times, rows, row)
    if not samples:
        raise FileNotFoundError("No telemetry coverage for this lap")
    sectors = [row.get(f"duration_sector_{i}") for i in (1, 2, 3)]
    sectors = [value if isinstance(value, (int, float)) and value > 0 else None for value in sectors]
    inconsistent = all(value is not None for value in sectors) and abs(sum(sectors) - row["lap_duration"]) > 0.02
    return {"samples": samples, "sectors": [None, None, None] if inconsistent else sectors}


def fetch_circuit(circuit, year):
    url = f"https://api.multiviewer.app/api/v1/circuits/{int(circuit)}/{int(year)}"
    headers = {"User-Agent": "Mozilla/5.0", "Accept": "application/json"}
    with urlopen(Request(url, headers=headers), timeout=7) as response:
        data = json.loads(response.read(512 * 1024))
    corners = [(str(item["number"]) + (item.get("letter") or ""), item["trackPosition"]["x"],
                item["trackPosition"]["y"]) for item in data["corners"]]
    return {"markers": corners, "x": data.get("x", []), "y": data.get("y", [])}


def project_corners(points, corners, tolerance):
    markers = []
    for label, px, py in corners:
        index = min(range(len(points)), key=lambda i: math.dist(points[i], (px, py)))
        if math.dist(points[index], (px, py)) <= tolerance:
            markers.append({"label": label, "index": index})
    return markers


def stored_corners(points, geometry):
    x, y = geometry.get("x", []), geometry.get("y", [])
    if not points or not x or not y:
        return []
    scale = max(max(x) - min(x), max(y) - min(y))
    if not scale:
        return []
    cx, cy = (max(x) + min(x)) / 2, (max(y) + min(y)) / 2
    corners = [(label, (px - cx) / scale, (cy - py) / scale) for label, px, py in geometry["markers"]]
    return project_corners(points, corners, 0.028)


def fetch_track(row, lap, corners=(), cancel=None):
    start = timestamp(row["date_start"])
    times, rows = timed(lap_window("location", row, cancel), ("x", "y"))
    if len(times) < 2 or times[0] > start or times[-1] < start + row["lap_duration"]:
        return {"points": [], "corners": []}
    points = [interpolate(times, rows, start + sample[0], (1, 2))[:2] for sample in lap["samples"]]
    x, y = zip(*points)
    scale = max(max(x) - min(x), max(y) - min(y))
    if not scale or math.dist(points[0], points[-1]) > scale * 0.14:
        return {"points": [], "corners": []}
    cx, cy = (max(x) + min(x)) / 2, (max(y) + min(y)) / 2
    markers = project_corners(points, corners, scale * 0.035)
    return {"points": [[round((px - cx) / scale, 5), round((cy - py) / scale, 5)] for px, py in points],
            "corners": markers, "complete": bool(corners) and len(markers) == len(corners)}
