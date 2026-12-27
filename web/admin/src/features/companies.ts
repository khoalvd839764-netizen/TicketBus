import type { CompanyDetailBe10 } from "@ticketbus/api-client";
import { formatVnDate } from "./format";

/** Đơn vị còn nhận tuyến được. */
export const canReceiveRoute = (status: string) => status !== "SUSPENDED" && status !== "TERMINATED";

/** Kiểm tra biểu mẫu chuyển giao tuyến; null là hợp lệ. Ngày dạng YYYY-MM-DD. */
export function transferError(
  f: { routeId: string; toCompanyId: string; handoverDate: string; endsOn: string },
  today: string,
): string | null {
  if (!f.routeId || !f.toCompanyId) return "Vui lòng chọn tuyến và đơn vị nhận.";
  if (!f.handoverDate || f.handoverDate < today) return "Ngày bàn giao phải từ hôm nay trở đi.";
  if (!f.endsOn || f.endsOn < f.handoverDate) return "Hợp đồng mới phải kết thúc từ ngày bàn giao trở đi.";
  return null;
}

/** Điều kiện để đơn vị hoạt động, cùng ngưỡng với server (docs/04-functions/company-onboarding.md). */
export function companyConditions(
  r: CompanyDetailBe10["readiness"],
): Array<{ label: string; ok: boolean; detail: string }> {
  return [
    {
      label: "Hợp đồng còn hiệu lực",
      ok: r.contract_started,
      detail: r.contract_started ? "Đang trong thời hạn" : "Chưa tới ngày bắt đầu hoặc đã hết hạn",
    },
    { label: "Ít nhất 2 Quản lý đơn vị đã đăng nhập", ok: r.managers_logged_in >= 2, detail: `${r.managers_logged_in}/2 người` },
    { label: "Ít nhất 1 IT đơn vị đã đăng nhập", ok: r.it_logged_in >= 1, detail: `${r.it_logged_in}/1 người` },
    { label: "Ít nhất 1 xe còn hạn phù hiệu", ok: r.active_vehicles >= 1, detail: `${r.active_vehicles} xe` },
  ];
}

export function companyProfileRows(d: CompanyDetailBe10): Array<[string, string]> {
  return [
    ["Mã số doanh nghiệp", d.business_code],
    ["Người đại diện", d.legal_representative || "Chưa có"],
    ["Địa chỉ", d.address || "Chưa có"],
    ["Giấy phép vận tải", d.license_no],
    ["Ngày cấp, nơi cấp", `${formatVnDate(d.license_issued_at)}, ${d.license_issuer}`],
    ["Xe đang dùng", `${d.vehicle_count} xe`],
  ];
}
