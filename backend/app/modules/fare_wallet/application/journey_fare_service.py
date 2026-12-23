"""BE15: fare_wallet nhận phương án từ route_crowding rồi gắn giá bằng đúng preview_fare (không viết công thức thứ hai)."""
from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.modules.fare_wallet.application.service import FareWalletService
from app.modules.route_crowding.application.journey_service import JourneyService
from app.modules.route_crowding.domain.journey_models import JourneyPolicy, JourneySearchRequest


class JourneyFareService:
    def __init__(self, db: Session) -> None:
        self.db = db
        self.fare_svc = FareWalletService(db)
        self.journey_svc = JourneyService(db)

    def _policy_float(self, policies: dict[str, str], key: str, default: float) -> float:
        raw = policies.get(key)
        try:
            return float(raw) if raw is not None else default
        except (TypeError, ValueError):
            return default

    def search_journeys(self, body: JourneySearchRequest) -> dict[str, Any]:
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
        transfer_window_min = self._policy_float(policies, "TRANSFER_WINDOW_MIN", 60.0)

        options, nearest_stop = self.journey_svc.plan_candidates(
            origin=(body.origin.lat, body.origin.lng),
            dest=(body.dest.lat, body.dest.lng),
            on_date=today,
            policy=j_policy,
        )

        # Gắn giá từng chặng bằng hàm tính giá sẵn có preview_fare
        for opt in options:
            bus_legs = [leg for leg in opt["legs"] if leg["mode"] == "BUS"]
            expected_total = 0
            min_balance = 0
            elapsed_since_first_board = 0.0
            spent_before_next_board = 0

            for idx, leg in enumerate(opt["legs"]):
                if leg["mode"] == "WALK":
                    if idx > 0:
                        elapsed_since_first_board += float(leg["duration_min"])
                    continue

                prev = self.fare_svc.preview_fare(
                    route_id=uuid.UUID(leg["route"]["id"]),
                    direction=leg["direction"],
                    from_seq=leg["from_stop"]["seq"],
                    to_seq=leg["to_stop"]["seq"],
                    user_id=None,
                )
                on_board = int(prev["max_fare"])
                expected = int(prev["final_fare"])
                exit_methods = prev.get("exit_methods") or []
                # Nếu tuyến tắt hết cách xuống thì hai số bằng nhau
                if not exit_methods:
                    expected = on_board

                is_transfer_leg = leg is not bus_legs[0]
                free_transfer = False
                if is_transfer_leg and elapsed_since_first_board + float(leg["wait_min"]) <= transfer_window_min:
                    free_transfer = True
                    expected = 0
                    on_board_needed = 0
                else:
                    on_board_needed = on_board

                leg["fare"] = {
                    "on_board": on_board,
                    "expected": expected,
                    "free_transfer": free_transfer,
                }
                min_balance = max(min_balance, spent_before_next_board + on_board_needed)
                spent_before_next_board += expected
                expected_total += expected
                elapsed_since_first_board += float(leg["duration_min"])

            opt["fare"] = {"min_balance": int(min_balance), "expected": int(expected_total)}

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
