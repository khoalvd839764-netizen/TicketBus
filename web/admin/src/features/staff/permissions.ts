import type { PanelSection } from "../../components";
import type { ManagerChoice } from "./forms";

/** Chữ trên tấm "Quyền sẽ có" (AA5, AA6, AA19). Ma trận chuẩn: docs/03-rbac. */
export function managerPermissions(
  choice: ManagerChoice,
  companyName: string | null,
): PanelSection[] {
  const inCompany = `Trong ${companyName || "đơn vị được chọn"}`;
  const table: Record<ManagerChoice, [string, string[], string[]]> = {
    MANAGER_COMPANY: [
      inCompany,
      [
        "Khóa khẩn cấp tài khoản, thu hồi khẩn cấp máy",
        "Phân ca, điều độ, duyệt đơn nghỉ",
        "Xử lý ca lệch tiền, đặt đơn giá lương",
        "Xem báo cáo của đơn vị",
      ],
      ["Tạo tài khoản nhân viên", "Sửa giá, tuyến, chính sách", "Xem dữ liệu đơn vị khác"],
    ],
    IT: [
      inCompany,
      [
        "Tạo, sửa, khóa, cho nghỉ nhân viên xe và thu ngân",
        "Duyệt, từ chối, thu hồi máy POS, máy quầy, đầu đọc",
        "Xem và đăng xuất phiên nhân viên của đơn vị",
      ],
      ["Tự cấp quyền quản lý", "Xem số tiền, lương, lượt khách", "Đặt hoặc xem mật khẩu"],
    ],
    MANAGER_CENTER: [
      "Toàn hệ thống",
      [
        "Lập hồ sơ đơn vị vận tải, soạn tuyến, giá, chính sách",
        "Đặt lịch chạy, duyệt hồ sơ HSSV",
        "Xử lý khiếu nại, nợ, lượt nghi vấn",
        "Xem báo cáo toàn hệ thống",
      ],
      [
        "Tự duyệt thay đổi mình soạn",
        "Phân ca, xử lý tiền thay đơn vị",
        "Hoàn tiền vượt ngưỡng khi chưa duyệt",
      ],
    ],
    ADMIN: [
      "Toàn hệ thống",
      [
        "Duyệt thay đổi bảng giá, chính sách, tuyến",
        "Quản lý tài khoản cấp quản lý và phiên quản lý",
        "Xem báo cáo toàn hệ thống",
      ],
      ["Tự xác nhận tài khoản Admin, Trung tâm mình tạo", "Tự khóa hoặc tự đổi vai trò"],
    ],
  };
  const [title, allow, deny] = table[choice];
  return [
    { title, kind: "allow", items: allow },
    { title: "Không có", kind: "deny", items: deny },
  ];
}

/** Tấm quyền của nhân viên (AF4, AF5): quyền chung chuyển sang "Cả hai" khi kiêm. */
export function staffPermissions(crew: boolean, cashier: boolean): PanelSection[] {
  const shared = "Xem ca, lương tạm tính, xin nghỉ trên App Nhân viên";
  const crewItems = ["Mở ca, soát vé, bán vé lẻ trên máy POS", "Ghi lượt thủ công miễn vé"];
  const cashierItems = [
    "Bán thẻ, nạp tiền, khóa thẻ mất trên máy quầy",
    "Nhận bàn giao tiền của ca xe",
    "Tiếp nhận hồ sơ ưu đãi",
  ];
  if (crew && cashier) {
    return [
      { title: "Nhân viên xe", kind: "allow", items: crewItems },
      { title: "Thu ngân", kind: "allow", items: cashierItems },
      { title: "Cả hai", kind: "allow", items: [shared] },
    ];
  }
  const has = (name: string, items: string[]): PanelSection => ({
    title: name,
    kind: "allow",
    items: [...items, shared],
  });
  const lacks = (name: string, items: string[]): PanelSection => ({
    title: `Không có, vì chưa chọn ${name}`,
    kind: "deny",
    items,
  });
  if (crew) return [has("Nhân viên xe", crewItems), lacks("Thu ngân", cashierItems)];
  if (cashier) return [has("Thu ngân", cashierItems), lacks("Nhân viên xe", crewItems)];
  return [lacks("Nhân viên xe", crewItems), lacks("Thu ngân", cashierItems)];
}
