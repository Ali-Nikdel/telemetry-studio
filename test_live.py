import base64
import json
import time
import unittest
import zlib
from threading import Event
from unittest.mock import patch
from urllib.error import HTTPError

import websocket

from live import LiveTiming, SEPARATOR, compact, decode_samples


SNAPSHOT = {
    "SessionInfo": {"Key": 1, "StartDate": "2026-12-05", "Name": "Qualifying",
                    "Meeting": {"Name": "Fixture Grand Prix"}},
    "SessionStatus": {"Status": "Started"},
    "DriverList": {"12": {"Tla": "TST", "BroadcastName": "Test Driver"}},
    "TimingData": {"SessionPart": 1, "Lines": {"12": {
        "Position": "1", "GapToLeader": "+1 LAP",
        "LastLapTime": {"Value": "1:30.155"}, "Sectors": [{"Value": "29.0"}, {"Value": "30.0"}],
    }}},
}
STAMP = "2026-12-05T14:00:00.123Z"


class LiveTimingTest(unittest.TestCase):
    def setUp(self):
        self.feed = LiveTiming()
        self.cancel = Event()
        self.feed.receive(self.cancel, SNAPSHOT, snapshot=True)

    def view(self, delay=0, age=0):
        self.feed.sample(time.monotonic() - age)
        return self.feed.view(delay)

    def test_partial_update_and_broadcast_delay(self):
        self.feed.receive(self.cancel, {"TrackStatus": {"Status": "1"}}, STAMP)
        first = self.view(age=10)
        self.assertEqual(first["status"], "live")
        self.feed.receive(self.cancel, {"TimingData": {"SessionPart": 2, "Lines": {
            "12": {"InPit": True, "Sectors": {"1": {"Value": "30.2", "PersonalFastest": True}}},
        }}, "TrackStatus": {"Status": "5"}}, "2026-12-05T14:00:01Z")
        now = self.view()
        delayed = self.view(delay=5)
        self.assertEqual((now["data"]["track"], now["data"]["stage"]), ("5", 2))
        self.assertEqual((delayed["data"]["track"], delayed["data"]["stage"]), ("1", 1))
        row = now["data"]["rows"][0]
        self.assertTrue(row["pit"])
        self.assertEqual(row["gap"], "+1 LAP")
        self.assertEqual([sector["Value"] for sector in row["sectors"]], ["29.0", "30.2", None])

    def test_new_session_clears_previous_board_and_rejects_old_year(self):
        self.view(age=10)
        self.feed.receive(self.cancel, {"SessionInfo": {"Key": 2, "StartDate": "2025-12-05"}}, STAMP)
        self.assertEqual(self.view()["data"], {})
        self.feed.receive(self.cancel, {"SessionInfo": {"Key": 3, "StartDate": "2026-12-05"}}, STAMP)
        self.assertEqual(self.view()["data"]["rows"], [])

    def test_out_of_order_update_and_explicit_correction(self):
        for stamp, value in [("14:00:02Z", True), ("14:00:01Z", False)]:
            self.feed.receive(self.cancel, {"TimingData": {"Lines": {"12": {"LastLapTime": {"Deleted": value}}}}},
                              "2026-12-05T" + stamp)
        self.assertTrue(self.view(age=2)["data"]["rows"][0]["last"]["Deleted"])
        self.feed.receive(self.cancel, {"TimingData": {"Lines": {"12": {"LastLapTime": {"Deleted": False}}}}},
                          "2026-12-05T14:00:03Z")
        self.assertFalse(self.view()["data"]["rows"][0]["last"]["Deleted"])

    def test_signalr_handshake_snapshot_and_delta(self):
        cancel = self.cancel
        frames = iter([{},
                       {"type": 3, "invocationId": "1", "result": SNAPSHOT},
                       {"type": 1, "target": "feed", "arguments": [
                           "TimingAppData", {"Lines": {"12": {"Stints": [{"Compound": "MEDIUM", "TotalLaps": 5}]}}},
                           STAMP]}])

        class FakeSocket:
            sent = []

            def settimeout(self, _):
                pass

            def send(self, message):
                self.sent.append(json.loads(message.removesuffix(SEPARATOR)))

            def recv(self):
                message = next(frames, None)
                if message is None:
                    cancel.set()
                    raise websocket.WebSocketTimeoutException()
                return json.dumps(message) + SEPARATOR

            def shutdown(self):
                pass

        socket = FakeSocket()
        with patch("live.open_socket", return_value=socket):
            self.feed.stream(cancel)
        self.assertEqual(socket.sent[0]["protocol"], "json")
        self.assertEqual(socket.sent[1]["target"], "Subscribe")
        self.assertEqual(self.feed.state["TimingAppData"]["Lines"]["12"]["Stints"][0]["Compound"], "MEDIUM")

    def test_auth_failure_can_be_restarted(self):
        error = HTTPError("https://example.test", 401, "Unauthorized", {}, None)
        with patch.object(self.feed, "stream", side_effect=error):
            self.feed.run(self.cancel)
        self.assertTrue(self.cancel.is_set())
        self.assertEqual(self.feed.view(0)["status"], "auth")

    def test_reconnect_snapshot_removes_stale_fields(self):
        self.feed.receive(self.cancel, {"TrackStatus": {"Status": "5"}}, STAMP)
        self.assertEqual(self.view(age=10)["data"]["track"], "5")
        self.feed.receive(self.cancel, SNAPSHOT, snapshot=True)
        self.assertIsNone(self.view()["data"]["track"])
        self.assertEqual(self.view(delay=5)["data"]["track"], "5")

    def test_exact_playback_cursor_does_not_follow_new_samples(self):
        self.feed.receive(self.cancel, {"TrackStatus": {"Status": "1"}}, STAMP)
        first = self.view(age=10)
        self.feed.receive(self.cancel, {"TrackStatus": {"Status": "5"}}, "2026-12-05T14:00:01Z")
        self.assertEqual(self.view()["data"]["track"], "5")
        paused = self.feed.view(0, first["at"])
        self.assertEqual(paused["at"], first["at"])
        self.assertEqual(paused["data"]["track"], "1")

    def test_compressed_positions_and_car_channels(self):
        def encode(data):
            coder = zlib.compressobj(wbits=-zlib.MAX_WBITS)
            return base64.b64encode(coder.compress(json.dumps(data).encode()) + coder.flush()).decode()

        positions = encode({"Position": [{"Timestamp": STAMP, "Entries": {"12": {"X": 5, "Y": -8}}}]})
        car = encode({"Entries": [{"Utc": STAMP, "Cars": {"12": {"Channels": {"2": 302, "4": False}}}}]})
        self.feed.receive(self.cancel, {"Position.z": positions, "CarData.z": car}, STAMP)
        self.assertEqual(self.feed.state["Position.z"]["12"]["y"], -8)
        self.assertEqual(self.feed.state["CarData.z"]["12"]["speed"], 302)
        self.assertIs(self.feed.state["CarData.z"]["12"]["brake"], False)
        self.assertEqual(decode_samples("Position.z", "corrupt", STAMP), {})

    def test_qualifying_gaps_use_current_stats_in_array_or_patch(self):
        self.feed.receive(self.cancel, {"TimingData": {"SessionPart": 3, "Lines": {"63": {
            "Position": "2",
            "Stats": [{"TimeDifftoPositionAhead": "+0.330"}, {}, {
                "TimeDiffToFastest": "+0.204", "TimeDifftoPositionAhead": "+0.204"}],
        }}}}, STAMP)
        row = self.view(age=10)["data"]["rows"][-1]
        self.assertEqual((row["gap"], row["interval"]), ("+0.204", "+0.204"))
        self.feed.receive(self.cancel, {"TimingData": {"Lines": {"63": {
            "Stats": {"2": {"TimeDifftoPositionAhead": "+0.000"}},
        }}}}, "2026-12-05T14:00:01Z")
        self.assertEqual(self.view()["data"]["rows"][-1]["interval"], "+0.000")

    def test_previous_sector_values_and_sparse_indices(self):
        self.feed.receive(self.cancel, {"TimingData": {"Lines": {"63": {
            "Sectors": {"0": {"Value": "22.860", "PreviousValue": "24.511", "PersonalFastest": True},
                        "2": {"Value": "", "PreviousValue": "40.167", "OverallFastest": True}},
        }}}}, STAMP)
        sectors = self.view()["data"]["rows"][-1]["sectors"]
        self.assertEqual([sector["Value"] for sector in sectors], ["22.860", None, "40.167"])
        self.assertTrue(sectors[0]["PersonalFastest"])
        self.assertTrue(sectors[2]["Previous"])
        self.assertFalse(sectors[2]["OverallFastest"])

    def test_race_keeps_feed_interval_and_lapped_gap(self):
        data = compact({"SessionInfo": {"Name": "Race"}, "TimingData": {"Lines": {"12": {
            "IntervalToPositionAhead": {"Value": "+1.541"}, "GapToLeader": "+1 LAP",
        }}}})
        self.assertEqual((data["rows"][0]["gap"], data["rows"][0]["interval"]), ("+1 LAP", "+1.541"))


if __name__ == "__main__":
    unittest.main()
