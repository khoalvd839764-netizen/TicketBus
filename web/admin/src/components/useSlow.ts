import { useEffect, useState } from "react";

/** Đúng sau 5 giây, để màn chờ đổi câu cho người dùng biết web không treo. */
export function useSlow(ms = 5000) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(id);
  }, [ms]);
  return slow;
}
