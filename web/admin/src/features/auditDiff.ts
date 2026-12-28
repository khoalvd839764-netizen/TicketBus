import type { AuditLogItem } from "@ticketbus/api-client";
import { formatMoney, formatVnDate } from "./format";
import { POLICIES, passName, policyName, policyText } from "./policies";
import { routeFieldText } from "./routes/routeChange";

export interface AuditDiffRow {
  key: string;
  label: string;
  before: string;
  after: string;
  changed: boolean;
}

type Data = Record<string, unknown>;

const FIELD_LABELS: Record<string, string> = {
  account_name: "Chủ tài khoản",
  account_number: "Số tài khoản",
  address: "Địa chỉ",
  affected_shifts: "Số ca bị ảnh hưởng",
  age: "Tuổi",
  allocations: "Phân bổ",
  amount: "Số tiền",
  approved_in_emergency: "Duyệt khẩn cấp",
  auth_method: "Cách xác thực",
  assignment_ids: "Ca được phân",
  award_type: "Hình thức giao",
  badge_expires_on: "Hạn phù hiệu",
  badge_no: "Số phù hiệu",
  bands: "Bậc số trạm",
  bank_bin: "Mã ngân hàng (BIN)",
  base_fare: "Giá vé lượt",
  blocked: "Bị chặn",
  blocked_reasons: "Lý do chặn",
  business_code: "Mã số doanh nghiệp",
  card_uid: "Mã thẻ",
  chain_flag_open: "Còn nghi vấn chưa xử lý",
  claimed_company_id: "Đơn vị được khai",
  company_activated: "Đơn vị được kích hoạt",
  company_id: "Đơn vị vận tải",
  concession: "Ưu đãi",
  concession_type: "Loại ưu đãi",
  contract: "Hợp đồng",
  contract_no: "Số hợp đồng",
  count: "Số lượng",
  day_type: "Loại ngày",
  debt_repaid: "Trừ vào nợ",
  decision: "Quyết định",
  decision_no: "Số quyết định",
  deposit_amount: "Tiền cọc thẻ",
  deposit_carried: "Tiền cọc chuyển sang",
  device_id: "Thiết bị",
  device_revoked: "Thiết bị bị thu hồi",
  difference: "Chênh lệch",
  direction: "Chiều",
  during_shift: "Trong ca",
  duty: "Công việc",
  ekyc_status: "Xác minh CCCD",
  ends_on: "Đến ngày",
  exit_methods: "Cách xác nhận xuống",
  exit_methods_suspended: "Tắt khẩn cấp",
  expected_amount: "Số phải nộp",
  expected_cash: "Số phải nộp",
  false_alarm: "Bấm nhầm",
  fare: "Giá vé",
  fare_group_id: "Nhóm giá",
  fare_mode: "Cách tính giá",
  found: "Tìm thấy",
  from_stops: "Từ trạm",
  handover_date: "Ngày bàn giao",
  initial_topup: "Nạp lần đầu",
  key: "Tham số",
  kind: "Loại",
  legal_representative: "Người đại diện",
  license_no: "Giấy phép vận tải",
  limit: "Ngưỡng",
  name: "Tên",
  network: "Mạng lưới",
  new_card_id: "Thẻ mới",
  new_card_uid: "Mã thẻ mới",
  new_cash: "Tiền mặt mới",
  old_card_id: "Thẻ cũ",
  old_card_status: "Trạng thái thẻ cũ",
  old_cash: "Tiền mặt cũ",
  pending_30d: "Đang chờ hoàn trong 30 ngày",
  pending_phone: "Số điện thoại mới chờ xác nhận",
  phone: "Số điện thoại",
  plate: "Biển số xe",
  policies: "Chính sách",
  price: "Giá",
  rate: "Đơn giá",
  readiness: "Điều kiện hoạt động",
  reason: "Lý do",
  reason_code: "Lý do",
  received_cash: "Số thực nhận",
  ref: "Số tuyến",
  refund_amount: "Tiền hoàn",
  refunded_30d: "Đã hoàn trong 30 ngày",
  remember_browser: "Nhớ trình duyệt",
  reopened_discrepancy: "Mở lại ca lệch",
  resolution: "Kết luận",
  revoked_sessions: "Số phiên bị đăng xuất",
  revoked_trusted_browsers: "Số trình duyệt đã nhớ bị thu hồi",
  role: "Vai trò",
  roles: "Vai trò",
  route_id: "Tuyến",
  route_ids: "Tuyến được giao",
  scan_count: "Số lượt",
  scope: "Phạm vi",
  seats: "Số chỗ",
  shifts: "Số ca",
  side: "Mặt giấy tờ",
  slip_code: "Mã phiếu",
  starts_on: "Từ ngày",
  status: "Trạng thái",
  subsidized: "Trợ giá",
  to_company_id: "Đơn vị nhận tuyến",
  to_stops: "Đến trạm",
  trips: "Số chuyến",
  trusted_browser_id: "Mã trình duyệt đã nhớ",
  unit: "Đơn vị tính",
  user_id: "Người liên quan",
  valid_from: "Hiệu lực từ",
  value: "Giá trị",
  vehicle_plate: "Biển số xe",
  warnings: "Cảnh báo",
  work_date: "Ngày làm việc",
};

const MONEY_KEYS = new Set([
  "amount", "base_fare", "debt_repaid", "deposit_amount", "deposit_carried", "difference", "expected_amount",
  "expected_cash", "fare", "initial_topup", "limit", "new_cash", "old_cash", "pending_30d", "price", "rate",
  "received_cash", "refund_amount", "refunded_30d",
]);

const ROUTE_KEYS = new Set(["exit_methods", "exit_methods_suspended", "fare_mode", "subsidized"]);

/** Giá trị mã hóa có cùng nghĩa ở mọi loại nhật ký. */
const VALUE_LABELS: Record<string, string> = {
  ACKNOWLEDGED: "Đã nhận",
  ACTIVE: "Đang hoạt động",
  ANSWERED: "Đã trả lời",
  APPROVED: "Đã duyệt",
  BACK: "Lượt về",
  CANCELLED: "Đã hủy",
  CLOSED: "Đã đóng",
  DELETED: "Đã xóa",
  DISCREPANCY: "Lệch tiền",
  DISMISSED: "Bỏ qua",
  ELDERLY: "Người cao tuổi",
  LOCKED: "Đã khóa",
  NEEDS_REPLACEMENT: "Cần người thay",
  NONE: "Không có",
  OPEN: "Đang mở",
  ORDER: "Đặt hàng",
  OUT: "Lượt đi",
  PENDING: "Đang chờ",
  RECONCILED: "Đã đối soát",
  REJECTED: "Từ chối",
  RESOLVED: "Đã xử lý",
  RETURNED: "Đã trả",
  REVOKED: "Đã thu hồi",
  STUDENT: "Học sinh, sinh viên",
  SUSPENDED: "Tạm ngừng",
  TENDER: "Đấu thầu",
  TERMINATED: "Đã chấm dứt",
  ADMIN: "Admin",
  CASHIER: "Thu ngân",
  CREW: "Nhân viên xe",
  IT: "IT đơn vị",
  MANAGER: "Quản lý",
  PASSENGER: "Khách hàng",
  CENTER_CARE: "Vé và khách hàng",
  CENTER_OPS: "Khai thác",
  COMPANY: "Đơn vị",
  password_otp: "Mật khẩu + mã OTP",
  password_trusted_browser: "Mật khẩu + trình duyệt đã nhớ",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;

const isData = (v: unknown): v is Data => typeof v === "object" && v !== null && !Array.isArray(v);

const labelOf = (key: string) => (key in POLICIES ? policyName(key) : (FIELD_LABELS[key] ?? key));

function valueText(key: string, value: unknown): string {
  if (value == null || value === "") return ROUTE_KEYS.has(key) ? routeFieldText(key, value) : "Không có";
  if (key in POLICIES) return policyText(key, String(value));
  if (key === "key") return policyName(String(value));
  if (ROUTE_KEYS.has(key)) return routeFieldText(key, value);
  if (MONEY_KEYS.has(key) && Number.isFinite(Number(value))) return formatMoney(Number(value));
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (Array.isArray(value)) {
    if (value.length === 0) return "Không có";
    return value.map((v) => (isData(v) ? inline(v) : valueText(key, v))).join("; ");
  }
  if (isData(value)) return inline(value);
  const text = String(value);
  if (UUID.test(text)) return `Mã ${text.slice(0, 8)}`;
  if (ISO_DAY.test(text)) return formatVnDate(text.slice(0, 10));
  if (key === "kind" && passName(text) !== text) return `Vé ${passName(text)}`;
  return VALUE_LABELS[text] ?? text;
}

const inline = (data: Data): string =>
  Object.entries(data)
    .filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => `${labelOf(k)}: ${valueText(k, v)}`)
    .join(", ");

/** Đưa các nhóm lồng nhau (hợp đồng, chính sách) ra cùng một cấp để so từng dòng. */
function flatten(data: Data | null, prefix = ""): Map<string, { key: string; value: unknown; data: Data }> {
  const out = new Map<string, { key: string; value: unknown; data: Data }>();
  for (const [key, value] of Object.entries(data ?? {})) {
    if (isData(value) && Object.keys(value).length) {
      for (const [k, v] of flatten(value, `${prefix}${key}.`)) out.set(k, v);
    } else {
      out.set(prefix + key, { key, value, data: data! });
    }
  }
  return out;
}

/** Tham số chính sách lưu dạng {key, value}: đọc giá trị theo đúng đơn vị của tham số đó. */
function cellText(cell: { key: string; value: unknown; data: Data }): string {
  const policy = cell.key === "value" ? String(cell.data.key ?? "") : "";
  if (policy in POLICIES && cell.value != null) return policyText(policy, String(cell.value));
  return valueText(cell.key, cell.value);
}

export function auditDiffRows(item: Pick<AuditLogItem, "before" | "after">): AuditDiffRow[] {
  const before = flatten(item.before);
  const after = flatten(item.after);
  return [...new Set([...before.keys(), ...after.keys()])].map((id) => {
    const b = before.get(id);
    const a = after.get(id);
    // Nhật ký chỉ ghi một phía thì nói rõ, không để hiểu nhầm là đã xóa giá trị
    const missing = (whole: Data | null) => (whole && Object.keys(whole).length ? "Không ghi" : "—");
    const beforeText = b ? cellText(b) : missing(item.before);
    const afterText = a ? cellText(a) : missing(item.after);
    return {
      key: id,
      label: labelOf((a ?? b)!.key),
      before: beforeText,
      after: afterText,
      changed: Boolean(a && b) && beforeText !== afterText,
    };
  });
}

/** Một dòng tóm tắt cho bảng: "Giá vé lượt: 7.000đ → 8.000đ". */
export function auditSummary(item: Pick<AuditLogItem, "before" | "after">): string {
  const rows = auditDiffRows(item);
  const main = rows.some((r) => r.changed) ? rows.filter((r) => r.changed) : rows.filter((r) => r.after !== "Không ghi");
  return main
    .slice(0, 2)
    .map((r) => (r.changed ? `${r.label}: ${r.before} → ${r.after}` : `${r.label}: ${r.after}`))
    .join(", ");
}
