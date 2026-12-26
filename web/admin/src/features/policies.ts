import { formatNumber } from "./format";

type Kind = "money" | "bool" | "number" | "percent" | "choice" | "text";

interface Policy {
  name: string;
  help: string;
  kind: Kind;
  unit?: string;
  choices?: Array<{ value: string; label: string }>;
}

const n = (name: string, unit: string, help: string): Policy => ({ name, unit, help, kind: "number" });
const money = (name: string, help: string): Policy => ({ name, help, kind: "money" });
const bool = (name: string, help: string): Policy => ({ name, help, kind: "bool" });

/** Tên và giải thích tiếng Việt cho tham số trong `FarePolicies`. */
export const POLICIES: Record<string, Policy> = {
  STUDENT_PERCENT: { name: "Học sinh, sinh viên được giảm", help: "Phần trăm giảm trên giá vé lượt. 50 nghĩa là vé 7.000đ còn 3.000đ (làm tròn xuống nghìn).", kind: "percent", unit: "%" },
  ELDERLY_MIN_AGE: n("Tuổi bắt đầu tính người cao tuổi", "tuổi", "Từ tuổi này được ưu đãi người cao tuổi."),
  ELDERLY_FARE: money("Giá vé người cao tuổi", "0đ là miễn vé."),
  INFANT_MAX_AGE: n("Trẻ nhỏ miễn vé khi dưới", "tuổi", "Nhân viên xe bấm lượt thủ công, không thu tiền."),
  CHILD_MAX_AGE: n("Còn tính trẻ em khi dưới", "tuổi", "Từ 6 tới dưới tuổi này đi giá trẻ em."),
  CHILD_FARE: money("Giá vé trẻ em", "Một giá cho mọi tuyến, trừ vào ví phụ huynh."),
  CHILD_DAILY_LIMIT: n("Mã QR trẻ em: số lượt mỗi ngày", "lượt", "Hết số lượt thì mã không dùng được trong ngày."),
  CHILD_QR_ENABLED: bool("Cho dùng mã QR in cho trẻ em", "Tắt thì trẻ đi một mình không dùng mã in được."),
  CHILD_NO_BALANCE_ACTION: { name: "Ví phụ huynh thiếu tiền khi trẻ lên xe", help: "Mặc định vẫn cho lên để không bỏ trẻ lại trạm.", kind: "choice", choices: [{ value: "ALLOW_DEBT", label: "Cho lên, ghi nợ" }, { value: "DENY", label: "Từ chối" }] },
  CHILD_EXPIRE_REMIND_DAYS: n("Nhắc mã trẻ em sắp hết hạn trước", "ngày", "Gửi thông báo cho phụ huynh."),
  COMPANION_MAX_CHILDREN: n("Số trẻ tối đa đi cùng một người lớn", "trẻ", "Trên một lượt quét của phụ huynh."),
  STUDENT_EXPIRE_REMIND_DAYS: n("Nhắc ưu đãi HSSV sắp hết hạn trước", "ngày", "Gửi thông báo trước ngày 30/9."),
  TRANSFER_MINUTES: n("Thời gian chuyển tuyến miễn phí", "phút", "Lên tuyến khác trong khoảng này thì chặng thứ hai 0đ."),
  CAP_DAY_ENABLED: bool("Bật trần giá trong ngày", "Đi đủ số lượt trần thì các lượt sau trong ngày không mất tiền."),
  CAP_DAY_RIDES: n("Trần ngày tính bằng", "lượt", "3 lượt nghĩa là mỗi ngày trả nhiều nhất bằng 3 vé."),
  CAP_WEEK_ENABLED: bool("Bật trần giá trong tuần", "Tuần tính từ thứ Hai tới Chủ nhật."),
  CAP_WEEK_RIDES: n("Trần tuần tính bằng", "lượt", "15 lượt nghĩa là mỗi tuần trả nhiều nhất bằng 15 vé."),
  MIN_TOPUP: money("Số tiền nạp ít nhất một lần", "Áp cho nạp trên app và tại quầy."),
  CARD_DEPOSIT: money("Tiền cọc thẻ NFC", "Thu khi làm thẻ, trả lại khi trả thẻ."),
  CARD_CASH_REFUND_LIMIT: money("Hoàn tiền mặt tối đa khi trả thẻ", "Mức hoàn tiền mặt tại quầy không được vượt."),
  REFUND_APPROVAL_LIMIT: money("Hoàn khiếu nại phải qua Admin khi vượt", "Tính tổng tiền đã hoàn cho một khách trong 30 ngày."),
  PASS_ACTIVATE_DAYS: n("Vé kỳ phải dùng lần đầu trong", "ngày", "Quá hạn chưa dùng thì vé hết hiệu lực."),
  MANUAL_HIGH_MIN_SCANS: n("Ca đủ bao nhiêu lượt thì xét lượt thủ công", "lượt", "Ca ít lượt hơn thì không gắn cờ."),
  MANUAL_HIGH_PERCENT: { name: "Gắn cờ khi lượt thủ công vượt", help: "Tỷ lệ lượt thủ công và CCCD trong một ca, để phát hiện khai khống.", kind: "percent", unit: "%" },
  CROWDING_LOW_PCT: { name: "Xe được coi là vắng khi dưới", help: "Số khách so với số chỗ của xe.", kind: "percent", unit: "%" },
  CROWDING_HIGH_PCT: { name: "Xe được coi là đông khi trên", help: "Giữa hai mức là đông vừa.", kind: "percent", unit: "%" },
  CROWDING_DEFAULT_SEATS: n("Số chỗ mặc định của xe", "chỗ", "Dùng khi xe chưa khai số chỗ."),
  DEVICE_PENDING_HOURS: n("Yêu cầu duyệt máy tự hết hạn sau", "giờ", "Quá hạn chưa duyệt thì nhân viên đăng nhập lại để gửi yêu cầu mới."),
  EXIT_METHODS: { name: "Cách xác nhận xuống xe được dùng", help: "Áp cho tuyến tính theo số trạm chưa cấu hình riêng.", kind: "choice", choices: [{ value: "APP,READER", label: "App điện thoại và đầu đọc cửa ra" }, { value: "APP", label: "Chỉ app điện thoại" }, { value: "READER", label: "Chỉ đầu đọc cửa ra" }, { value: "NONE", label: "Tắt hết" }] },
  EXIT_COUNTDOWN_S: n("Xuống bằng app: đếm ngược", "giây", "Thời gian khách xuống hẳn trước khi app gửi xác nhận."),
  EXIT_SECOND_MEASURE_S: n("Xuống bằng app: đo vị trí lần hai ở giây", "giây", "So hai lần đo để biết khách đã rời xe."),
  EXIT_RADIUS_M: n("Bán kính coi là đang ở trạm", "mét", "Ngoài bán kính này thì chưa được xác nhận xuống."),
  EXIT_MAX_ACCURACY_M: n("Sai số GPS tối đa chấp nhận", "mét", "Định vị kém hơn mức này thì không dùng."),
  EXIT_LEAVE_DISTANCE_M: n("Khoảng cách coi là đã rời xe", "mét", "Điện thoại cách xe từ mức này là đã xuống."),
  EXIT_WAIT_SECONDS: n("Chờ xe rời trạm tối đa", "giây", "Quá thời gian này khách bấm lại."),
  EXIT_POLL_INTERVAL_S: n("Khi chờ xe rời, đo lại mỗi", "giây", "Nhịp đo lại vị trí."),
  EXIT_BUS_VISIT_WINDOW_MIN: n("Xe phải ghé trạm trong vòng", "phút", "Xe không ghé trạm đó gần đây thì không hoàn tiền và đánh dấu nghi vấn."),
  EXIT_BUS_STALE_SECONDS: n("Vị trí xe cũ quá thì bỏ qua", "giây", "Chỉ so với vị trí xe đủ mới."),
  EXIT_MATCH_HOURS: n("Ghép lượt xuống với lượt lên trong", "giờ", "Quá thời gian này không ghép được."),
  EXIT_SIGNAL_TTL_S: n("Tín hiệu báo xuống lên máy soát vé còn hiệu lực", "giây", "Sau đó máy không kêu nữa."),
  OFFLINE_EXIT_MAX_HOURS: n("Xác nhận xuống lúc mất mạng được gửi bù trong", "giờ", "Điện thoại có mạng lại phải gửi trong hạn này."),
  VEHICLE_POS_RETENTION_DAYS: n("Giữ vị trí xe", "ngày", "Để xử lý khiếu nại, sau đó xóa."),
  POS_GPS_INTERVAL_S: n("Máy soát vé gửi vị trí xe mỗi", "giây", "Nhịp gửi GPS của xe."),
  STOP_MISMATCH_THRESHOLD: n("Gắn cờ khi số trạm bị chỉnh tay lệch từ", "trạm", "So trạm máy ghi với vị trí GPS."),
  JOURNEY_WALK_MAX_M: n("Tìm đường: đi bộ tới trạm xa nhất", "mét", "Trạm xa hơn thì không gợi ý."),
  JOURNEY_TRANSFER_WALK_M: n("Tìm đường: đi bộ khi chuyển tuyến xa nhất", "mét", "Giữa hai trạm chuyển."),
  JOURNEY_WALK_KMH: n("Tìm đường: tốc độ đi bộ", "km/giờ", "Để ước tính thời gian."),
  JOURNEY_BUS_KMH: n("Tìm đường: tốc độ xe buýt", "km/giờ", "Để ước tính thời gian."),
  JOURNEY_WAIT_MIN: n("Tìm đường: chờ xe mỗi lần lên", "phút", "Cộng vào thời gian dự kiến."),
  JOURNEY_TRANSFER_PENALTY_MIN: n("Tìm đường: điểm trừ cho mỗi lần chuyển", "phút", "Chỉ để xếp hạng phương án."),
  PICKUP_TTL_MIN: n("Báo xe đón: tự hết hạn sau", "phút", "Quá hạn thì máy soát vé không hiện nữa, khách báo lại được."),
  PICKUP_SHOW_STOPS: n("Báo xe đón: hiện khi xe còn cách tối đa", "trạm", "Xe ở xa hơn chưa thấy khách chờ."),
  PICKUP_RADIUS_M: n("Báo xe đón: khách phải ở gần trạm trong", "mét", "Ngoài khoảng này thì không báo được."),
  PICKUP_MAX_PER_HOUR: n("Báo xe đón: mỗi khách tối đa mỗi giờ", "lần", "Chặn báo khống."),
};

export const policyName = (key: string) => POLICIES[key]?.name ?? key;

/** Giá trị đang lưu thành chữ dễ đọc: "7.000đ", "Bật", "50%". */
export function policyText(key: string, value: string): string {
  const p = POLICIES[key];
  if (!p) return value;
  if (p.kind === "money") return `${formatNumber(Number(value))}đ`;
  if (p.kind === "bool") return ["true", "1", "yes"].includes(value.toLowerCase()) ? "Bật" : "Tắt";
  if (p.kind === "choice") return p.choices?.find((c) => c.value === value)?.label ?? value;
  if (p.kind === "percent") return `${value}%`;
  return p.unit ? `${value} ${p.unit}` : value;
}

/** Nhóm trong danh sách chọn cho dễ tìm; tham số không khớp nhóm nào nằm ở "Vé và ưu đãi". */
export const POLICY_GROUPS: Array<{ label: string; match: RegExp }> = [
  { label: "Xác nhận xuống xe", match: /^(EXIT_|OFFLINE_EXIT)/ },
  { label: "Gợi ý đường đi", match: /^JOURNEY_/ },
  { label: "Độ đông của xe", match: /^CROWDING_/ },
  { label: "Thiết bị và chống gian lận", match: /^(DEVICE_|MANUAL_|STOP_MISMATCH|VEHICLE_POS|POS_GPS)/ },
  { label: "Trần giá", match: /^CAP_/ },
];

export function groupPolicies<T extends { key: string }>(policies: T[]): Array<{ label: string; items: T[] }> {
  const groups = [{ label: "Vé và ưu đãi", match: null as RegExp | null }, ...POLICY_GROUPS].map((g) => ({
    label: g.label,
    items: policies.filter((p) =>
      g.match ? g.match.test(p.key) : !POLICY_GROUPS.some((other) => other.match.test(p.key)),
    ),
  }));
  return groups.filter((g) => g.items.length);
}

const PASS_NAMES: Record<string, string> = {
  DAY: "ngày",
  WEEK: "tuần",
  MONTH_ROUTE: "tháng một tuyến",
  MONTH_ALL: "tháng mọi tuyến",
};

export const passName = (kind: string) => PASS_NAMES[kind] ?? kind;
