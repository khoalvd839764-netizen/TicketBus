import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** Máy đang bật giảm chuyển động; null khi chưa hỏi xong. */
export function useReduceMotion(): boolean | null {
  const [reduce, setReduce] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (v) => alive && setReduce(v),
      () => alive && setReduce(false),
    );
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

/** true khi đã chờ quá `ms`. */
export function useWaitedLong(waiting = true, ms = 5000): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    setLong(false);
    if (!waiting) return undefined;
    const id = setTimeout(() => setLong(true), ms);
    return () => clearTimeout(id);
  }, [waiting, ms]);
  return long;
}
