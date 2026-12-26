import { useEffect, useRef, useState } from "react";
import type { WalkRouteResponse } from "@ticketbus/api-client";
import { usePassengerApi } from "../../lib/api";
import { isOnLeg, type GuideFix, type GuideStep } from "../../logic/guide";
import { createRerouter, stepMarks, viewWalk, type WalkView } from "../../logic/walk";

/**
 * Đường đi bộ theo phố cho bước đi bộ hiện tại, tự hỏi lại khi khách đi lệch.
 * Chưa có đường (mất mạng, dịch vụ tắt) thì trả null, màn vẫn chỉ hướng thẳng.
 */
export function useWalkRoute(step: GuideStep | undefined, fix: GuideFix | null) {
  const { api } = usePassengerApi();
  const [found, setFound] = useState<{ step: GuideStep; route: WalkRouteResponse; marks: number[] } | null>(null);
  const [view, setView] = useState<{ step: GuideStep; view: WalkView } | null>(null);
  const [rerouting, setRerouting] = useState(false);
  const along = useRef(0);
  const asking = useRef(createRerouter()).current;
  const stepRef = useRef(step);
  stepRef.current = step;

  useEffect(() => {
    along.current = 0;
    setRerouting(false);
    asking.reset();
  }, [step, asking]);

  const mine = found && found.step === step ? found : null;
  useEffect(() => {
    if (step?.kind !== "WALK") return;
    // Khách ở xa (xem thử) thì tính từ đầu chặng, không phải từ chỗ đang ngồi
    const here = fix && isOnLeg(step, fix) ? fix : null;
    let off: boolean | null = null;
    if (mine && here) {
      const next = viewWalk(mine.route, mine.marks, here, along.current);
      along.current = next.along;
      setView({ step, view: next });
      off = next.off;
    } else if (mine) return;
    if (!asking.shouldAsk(off)) return;
    if (mine) setRerouting(true);
    const from = here ? { lat: here.lat, lng: here.lng } : { lat: step.path[0][0], lng: step.path[0][1] };
    api
      .getWalkRoute({ from, to: { lat: step.target[0], lng: step.target[1] } })
      .then((route) => {
        if (stepRef.current !== step || route.path.length < 2 || !route.steps.length) return;
        along.current = 0;
        setView(null);
        setFound({ step, route, marks: stepMarks(route) });
      })
      .catch(() => undefined)
      .finally(() => {
        if (stepRef.current === step) setRerouting(false);
      });
  }, [step, fix, mine, api, asking]);

  const current = mine && view && view.step === step ? view.view : null;
  return { route: mine?.route ?? null, view: current, rerouting };
}
