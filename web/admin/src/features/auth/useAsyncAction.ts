import { useState } from "react";
import { createSingleFlight } from "./singleFlight";

/** Chống bấm hai lần gửi hai yêu cầu đồng thời. */
export function useAsyncAction() {
  const [busy, setBusy] = useState(false);
  const [run] = useState(() => createSingleFlight(setBusy));
  return { busy, run };
}
