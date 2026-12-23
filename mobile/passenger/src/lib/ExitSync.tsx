import { useEffect, useRef } from "react";
import { AppState, ToastAndroid } from "react-native";
import { resendPending, SIGNATURE_HINT } from "../logic/exit";
import { usePassengerApi } from "./api";
import { busyExits, dropPending, loadPending, signExit } from "./exitStore";

const EVERY_MS = 30_000;

const errorCode = (err: unknown) => (err as { problem?: { code?: string } } | null)?.problem?.code;

/** Gửi lại yêu cầu xuống xe đã lưu khi có mạng lại; quá 24 giờ thì bỏ. */
export function ExitSync() {
  const { api, session } = usePassengerApi();
  const userId = session?.user_id;
  const running = useRef(false);

  useEffect(() => {
    if (!userId) return;
    const flush = async () => {
      if (running.current || AppState.currentState !== "active") return;
      running.current = true;
      try {
        for (const item of await loadPending(userId)) {
          const id = item.payload.exit_id;
          if (busyExits.has(id)) continue;
          busyExits.add(id);
          try {
            const out = await resendPending(
              item,
              Date.now(),
              (p) => api.confirmExit(p),
              (p) => signExit(userId, p),
            );
            if (out.kind === "kept") continue;
            await dropPending(userId, id);
            if (out.kind === "answered") ToastAndroid.show(out.result.message, ToastAndroid.LONG);
            if (out.kind === "refused" && errorCode(out.error) === "EXIT_SIGNATURE_INVALID") {
              ToastAndroid.show(SIGNATURE_HINT, ToastAndroid.LONG);
            }
          } finally {
            busyExits.delete(id);
          }
        }
      } finally {
        running.current = false;
      }
    };
    void flush();
    const timer = setInterval(() => void flush(), EVERY_MS);
    const sub = AppState.addEventListener("change", (s) => s === "active" && void flush());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [api, userId]);

  return null;
}
