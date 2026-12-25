"""Đổi mục `sched` của toidi-data thành giờ xuất bến (phút từ 0 giờ). Tách riêng để test không cần database."""
from __future__ import annotations


def _active(sched: list[dict], weekday: int) -> list[dict]:
    return [s for s in sched if s["days"][weekday] == "1"]


def departures(sched: list[dict], weekday: int) -> list[int]:
    out: set[int] = set()
    for s in _active(sched, weekday):
        if "dep" in s:
            out.update(t // 60 for t in s["dep"])
        elif s["headway"] > 0:
            out.update(t // 60 for t in range(s["start"], s["end"] + 1, s["headway"]))
    return sorted(out)


def rules_for(sched: list[dict], weekday: int, deps: list[int]) -> tuple[str, dict]:
    """Một khung tần suất tròn phút thì lưu dạng HEADWAY như nhập trên web, còn lại lưu danh sách giờ."""
    active = _active(sched, weekday)
    hhmm = lambda m: f"{m // 60:02d}:{m % 60:02d}"
    if len(active) == 1 and "headway" in active[0] and active[0]["headway"] % 60 == 0 and active[0]["start"] % 60 == 0:
        return "HEADWAY", {"first_time": hhmm(deps[0]), "last_time": hhmm(deps[-1]), "headway_min": active[0]["headway"] // 60}
    return "LIST", {"departure_times": [hhmm(m) for m in deps]}
