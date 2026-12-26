"""Đổi lịch của bộ dữ liệu tham khảo thành giờ xuất bến (db/seed/load_timetables_core.py)."""

import importlib.util
from pathlib import Path

import pytest

# Trong repo thì db/ ở gốc; trong container test thì db/ được gắn cạnh tests/
_HERE = Path(__file__).resolve()
SRC = next((p / "db/seed/load_timetables_core.py" for p in _HERE.parents if (p / "db/seed/load_timetables_core.py").is_file()), None)
if SRC is None:
    pytest.skip("không có thư mục db/", allow_module_level=True)
spec = importlib.util.spec_from_file_location("load_timetables_core", SRC)
core = importlib.util.module_from_spec(spec)
spec.loader.exec_module(core)


def test_single_window_is_headway_and_other_days_are_empty():
    sched = [{"days": "1111100", "start": 18000, "end": 21600, "headway": 1200}]
    deps = core.departures(sched, 2)
    assert deps == [300, 320, 340, 360]
    assert core.rules_for(sched, 2, deps) == ("HEADWAY", {"first_time": "05:00", "last_time": "06:00", "headway_min": 20})
    assert core.departures(sched, 6) == []


def test_fixed_times_and_two_windows_become_list():
    sched = [{"days": "1111111", "dep": [68700]}, {"days": "1111111", "start": 18000, "end": 19800, "headway": 900}]
    deps = core.departures(sched, 2)
    assert deps == [300, 315, 330, 1145]
    mode, rules = core.rules_for(sched, 2, deps)
    assert mode == "LIST" and rules["departure_times"] == ["05:00", "05:15", "05:30", "19:05"]
