"""BE15: fare_wallet nhận phương án từ route_crowding rồi gắn giá bằng đúng preview_fare (không viết công thức thứ hai)."""
from __future__ import annotations

import math
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.modules.fare_wallet.application.service import FareWalletService, _parse_policy_config
from app.modules.route_crowding.application.journey_service import JourneyService
from app.modules.route_crowding.domain.journey_models import (
    JourneyPolicy,
    JourneySearchRequest,
    select_options,
)


class _MemoRepo:
    """Nhớ kết quả các hàm đọc trong một lần tìm đường: hàng chục phương án hỏi đi hỏi lại cùng tuyến, cùng ngày."""

    def __init__(self, repo: Any) -> None:
        self._repo = repo
        self._seen: dict[Any, Any] = {}

    def __getattr__(self, name: str) -> Any:
        fn = getattr(self._repo, name)
        if not name.startswith("get_"):
            return fn

        def cached(*args: Any, **kwargs: Any) -> Any:
            key = (name, args, tuple(sorted(kwargs.items())))
            if key not in self._seen:
                self._seen[key] = fn(*args, **kwargs)
            return self._seen[key]

        return cached


class JourneyFareService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.fare_svc = FareWalletService(db)
        self.fare_svc.repo = _MemoRepo(self.fare_svc.repo)  # type: ignore[assignment]
        self.journey_svc = JourneyService(db)

    def _policy_float(self, policies: dict[str, str], key: str, default: float) -> float:
        """Giá trị hỏng (0, âm, chữ, nan, quá lớn) thì dùng mặc định."""
        try:
            value = float(policies[key])
        except (KeyError, TypeError, ValueError):
            return default
        return value if math.isfinite(value) and 0.1 <= value <= 1_000_000 else default

    def search_journeys(self, body: JourneySearchRequest) -> dict[str, Any]:
        # Mọi phương án tính giá ở cùng một thời điểm
        now = datetime.now(timezone.utc)
        today = self.fare_svc.today_business_date()
        policies = self.fare_svc.repo.get_policies_at(today)
        j_policy = JourneyPolicy(
            walk_max_m=self._policy_float(policies, "JOURNEY_WALK_MAX_M", 700.0),
            transfer_walk_m=self._policy_float(policies, "JOURNEY_TRANSFER_WALK_M", 300.0),
            walk_kmh=self._policy_float(policies, "JOURNEY_WALK_KMH", 4.5),
            bus_kmh=self._policy_float(policies, "JOURNEY_BUS_KMH", 18.0),
            wait_min=self._policy_float(policies, "JOURNEY_WAIT_MIN", 10.0),
            transfer_penalty_min=self._policy_float(policies, "JOURNEY_TRANSFER_PENALTY_MIN", 10.0),
        )
        # Cùng khóa và mặc định với hàm tính giá thật
        transfer_window_min = _parse_policy_config(policies).transfer_minutes

        options, nearest_stop = self.journey_svc.plan_candidates(
            origin=(body.origin.lat, body.origin.lng),
            dest=(body.dest.lat, body.dest.lng),
            on_date=today,
            policy=j_policy,
        )

        # Nhiều phương án dùng chung tuyến và số trạm, nên nhớ kết quả preview_fare trong một lần gọi
        previews: dict[tuple[str, str, int | None], dict[str, Any]] = {}

        def preview(leg: dict[str, Any], with_exit: bool) -> dict[str, Any]:
            from_seq = leg["from_stop"]["seq"] if with_exit else None
            to_seq = leg["to_stop"]["seq"] if with_exit else None
            key = (leg["route"]["id"], leg["direction"], leg["stops_count"] if with_exit else None)
            if key not in previews:
                previews[key] = self.fare_svc.preview_fare(
                    route_id=uuid.UUID(leg["route"]["id"]),
                    direction=leg["direction"],
                    from_seq=from_seq,
                    to_seq=to_seq,
                    user_id=None,
                    now=now,
                )
            return previews[key]

        # Gắn giá từng chặng bằng hàm tính giá sẵn có preview_fare
        for opt in options:
            expected_total = 0
            min_balance = 0
            elapsed_since_first_board = 0.0
            boarded = False

            for leg in opt["legs"]:
                if leg["mode"] == "WALK":
                    if boarded:
                        elapsed_since_first_board += float(leg["duration_min"])
                    continue

                free_transfer = boarded and elapsed_since_first_board + float(leg["wait_min"]) <= transfer_window_min
                if free_transfer:
                    on_board = expected = 0
                else:
                    boarding = preview(leg, with_exit=False)
                    # Số thu khi lên: bậc cao nhất, đã áp giảm giá
                    on_board = int(boarding["final_fare"])
                    expected = (
                        int(preview(leg, with_exit=True)["final_fare"]) if boarding["exit_methods"] else on_board
                    )

                leg["fare"] = {"on_board": on_board, "expected": expected, "free_transfer": free_transfer}
                min_balance = max(min_balance, expected_total + on_board)
                expected_total += expected
                elapsed_since_first_board += float(leg["duration_min"])
                boarded = True

            opt["fare"] = {"min_balance": int(min_balance), "expected": int(expected_total)}

        options = select_options(options)

        # Gắn nhãn: FASTEST, LEAST_WALK, CHEAPEST
        if options:
            min_dur = min(o["duration_min"] for o in options)
            min_walk = min(o["walk_m"] for o in options)
            min_fare = min(o["fare"]["expected"] for o in options)
            for o in options:
                labels: list[str] = []
                if o["duration_min"] == min_dur:
                    labels.append("FASTEST")
                if o["walk_m"] == min_walk:
                    labels.append("LEAST_WALK")
                if o["fare"]["expected"] == min_fare:
                    labels.append("CHEAPEST")
                o["labels"] = labels

        res: dict[str, Any] = {"options": options}
        if not options and nearest_stop is not None:
            res["nearest_stop"] = nearest_stop
        return res
