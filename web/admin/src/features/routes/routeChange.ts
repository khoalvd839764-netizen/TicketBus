/** Nội dung yêu cầu thay đổi tuyến (AB10) và cách đọc cờ tắt khẩn cấp xác nhận xuống. */

export function methodList(value: unknown): string[] {
  return String(value ?? "")
    .split(",")
    .map((x) => x.trim().toUpperCase())
    .filter((x) => x === "APP" || x === "READER");
}

export interface RouteChangeForm {
  name: string;
  fareGroupId: string;
  fareMode: "FLAT" | "STOP_COUNT";
  /** Rỗng = theo mặc định, NONE = tắt hết. */
  exitMethods: string;
  /** Cách đang tắt khẩn cấp mà người soạn chủ động chọn bật lại. */
  reenable: string[];
}

/**
 * Cờ tắt khẩn cấp có hiệu lực ngay khi duyệt, nên chỉ gửi khi người soạn chọn bật lại;
 * giá trị gửi đi là các cách còn tắt sau đó.
 */
export function buildRouteAfter(
  route: { ref: string; name: string; exit_methods_suspended: string | null },
  form: RouteChangeForm,
): Record<string, unknown> {
  const suspended = methodList(route.exit_methods_suspended);
  const remaining = suspended.filter((m) => !form.reenable.includes(m));
  return {
    ref: route.ref,
    // Chỉ gửi khi đổi: tên mới chờ tới ngày hiệu lực mới dùng
    ...(form.name.trim() && form.name.trim() !== route.name ? { name: form.name.trim() } : {}),
    fare_group_id: form.fareGroupId,
    fare_mode: form.fareMode,
    exit_methods: form.fareMode === "STOP_COUNT" ? form.exitMethods : null,
    ...(remaining.length < suspended.length ? { exit_methods_suspended: remaining.join(",") } : {}),
  };
}

/** Các cách đang tắt khẩn cấp sẽ được bật lại nếu duyệt yêu cầu này. */
export function reenabledMethods(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): string[] {
  if (!after || !("exit_methods_suspended" in after)) return [];
  const remaining = methodList(after.exit_methods_suspended);
  return methodList(before?.exit_methods_suspended).filter((m) => !remaining.includes(m));
}

const ROUTE_FIELD_LABELS: Record<string, string> = {
  ref: "Số tuyến",
  name: "Tên tuyến",
  network: "Mạng lưới",
  fare_group_id: "Nhóm giá",
  fare_mode: "Cách tính giá",
  exit_methods: "Cách xác nhận xuống",
  exit_methods_suspended: "Tắt khẩn cấp",
  subsidized: "Trợ giá",
};

export function routeFieldLabel(key: string): string {
  return ROUTE_FIELD_LABELS[key] ?? key;
}

export function routeFieldText(key: string, value: unknown): string {
  if (key === "exit_methods_suspended") {
    const list = methodList(value);
    return list.length ? `Đang tắt: ${list.join(", ")}` : "Không tắt";
  }
  if (key === "exit_methods") {
    if (value === "NONE") return "Tắt hết";
    if (value === "" || value == null) return "Theo mặc định";
  }
  if (key === "fare_mode") {
    if (value === "FLAT") return "Đồng giá";
    if (value === "STOP_COUNT") return "Theo số trạm";
  }
  if (key === "subsidized") {
    if (value === true) return "Có trợ giá";
    if (value === false) return "Không trợ giá";
  }
  return value == null ? "—" : String(value);
}
