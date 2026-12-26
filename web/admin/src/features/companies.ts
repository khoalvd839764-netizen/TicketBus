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
