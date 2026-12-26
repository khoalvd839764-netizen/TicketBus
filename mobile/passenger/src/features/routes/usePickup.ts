import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { createRandom, uuid7, type PickupCloseReason, type PickupResponse } from "@ticketbus/api-client";
import { formatApiError, usePassengerApi } from "../../lib/api";
import type { GuideFix, GuideStep } from "../../logic/guide";
import { createLeaveWatch, PICKUP_POLL_MS } from "../../logic/pickup";

/** Một yêu cầu báo xe đón cho bước chờ xe hiện tại. Đổi bước, rời trạm hoặc đóng màn thì tự gỡ. */
export function usePickup(step: GuideStep | undefined, fix: GuideFix | null, onBoarded: () => void) {
  const { api } = usePassengerApi();
  const [active, setActive] = useState<PickupResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const idRef = useRef<string | null>(null);
  const boardedRef = useRef(onBoarded);
  boardedRef.current = onBoarded;
  const left = useRef(createLeaveWatch());

  /** Gỡ ở server; lỗi mạng thì yêu cầu tự hết hạn, không giữ khách lại. */
  const close = useCallback(
    (reason: PickupCloseReason) => {
      const id = idRef.current;
      idRef.current = null;
      setActive(null);
      setLost(false);
      if (id) api.closePickup(id, reason).catch(() => undefined);
    },
    [api],
  );

  // Rời bước chờ xe: sang bước sau là đã lên xe, còn lại là thôi không chờ nữa
  const nextReason = useRef<PickupCloseReason>("CANCELLED");
  useEffect(() => {
    left.current = createLeaveWatch();
    setMessage(null);
    nextReason.current = "CANCELLED";
    return () => close(nextReason.current);
  }, [step, close]);

  useEffect(() => {
    if (!active || !fix || step?.kind !== "BOARD") return;
    if (left.current(fix, step.target)) {
      close("LEFT_STOP");
      setMessage("Bạn đã rời trạm nên app đã hủy báo xe.");
    }
  }, [active, fix, step, close]);

  const activeId = active?.request_id;
  useEffect(() => {
    if (!activeId) return undefined;
    let asking = false;
    const poll = async () => {
      if (asking || AppState.currentState !== "active") return;
      asking = true;
      try {
        const res = await api.getPickup(activeId);
        if (idRef.current !== activeId) return;
        setLost(false);
        if (res.status === "OPEN") {
          setActive(res);
          return;
        }
        idRef.current = null;
        setActive(null);
        if (res.status === "BOARDED") boardedRef.current();
        else setMessage(res.status === "EXPIRED" ? "Báo xe đã hết hạn. Bạn báo lại nếu vẫn đang chờ." : "Báo xe đã được hủy.");
      } catch {
        if (idRef.current === activeId) setLost(true);
      } finally {
        asking = false;
      }
    };
    const timer = setInterval(() => void poll(), PICKUP_POLL_MS);
    return () => clearInterval(timer);
  }, [activeId, api]);

  const ask = async () => {
    if (busy || step?.kind !== "BOARD" || !fix) return;
    const id = uuid7(createRandom(`pickup|${Date.now()}|${Math.random()}|${Math.random()}`));
    idRef.current = id;
    setBusy(true);
    setMessage(null);
    try {
      const res = await api.createPickup({
        request_id: id,
        route_id: step.bus.route.id,
        direction: step.bus.direction,
        from_seq: step.bus.from_stop.seq,
        to_seq: step.bus.to_stop.seq,
        lat: fix.lat,
        lng: fix.lng,
        accuracy_m: fix.accuracy,
        is_mocked: !!fix.mocked,
      });
      // Khách đã rời bước trong lúc chờ trả lời: lệnh gỡ có thể tới trước lệnh tạo nên gỡ lại
      if (idRef.current !== id) api.closePickup(id, "CANCELLED").catch(() => undefined);
      else setActive(res);
    } catch (err) {
      if (idRef.current !== id) return;
      idRef.current = null;
      setMessage(formatApiError(err).message);
      // Hết giờ chờ thì server có thể đã nhận: gỡ cho chắc
      api.closePickup(id, "CANCELLED").catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  /** Gọi ngay trước khi sang bước "trên xe". Giữ nguyên hàm: màn dẫn đường dùng nó trong effect. */
  const boarding = useCallback(() => {
    nextReason.current = "BOARDED";
  }, []);

  return {
    active,
    busy,
    lost,
    message,
    ask,
    cancel: () => close("CANCELLED"),
    boarding,
  };
}
