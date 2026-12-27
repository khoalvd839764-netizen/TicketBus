import type { RoleGrant, UserStatus, DeviceKind, DeviceStatus } from "@ticketbus/api-client";
import type { NavItem, SidebarTheme, BadgeTone } from "../../components";
import { lowerFirst } from "../format";

export type PrimaryRole = "ADMIN" | "MANAGER_CENTER" | "MANAGER_COMPANY" | "IT";

export type CenterScope = "CENTER_OPS" | "CENTER_CARE";
export const CENTER_SCOPES: CenterScope[] = ["CENTER_OPS", "CENTER_CARE"];
const CENTER_SCOPE_LABELS: Record<CenterScope, string> = {
  CENTER_OPS: "Khai thác",
  CENTER_CARE: "Vé và khách hàng",
};

export const centerScopes = (roles: RoleGrant[]): CenterScope[] =>
  CENTER_SCOPES.filter((s) => roles.some((r) => r.role === "MANAGER" && r.scope === s));

export function derivePrimaryRole(roles: RoleGrant[]): PrimaryRole | null {
  if (roles.some((r) => r.role === "ADMIN")) return "ADMIN";
  if (centerScopes(roles).length) return "MANAGER_CENTER";
  if (roles.some((r) => r.role === "MANAGER" && r.scope === "COMPANY")) return "MANAGER_COMPANY";
  if (roles.some((r) => r.role === "IT")) return "IT";
  return null;
}

export interface RoleMeta {
  theme: SidebarTheme;
  roleTitle: string;
  scopeLabel: string;
  defaultPath: string;
  sessionGroupLabel: string;
  /** Chỉ gồm mục đã làm ở mốc này. */
  navItems: NavItem[];
}

export function getRoleMeta(
  role: PrimaryRole,
  companyName: string | null,
  scopes: CenterScope[] = CENTER_SCOPES,
): RoleMeta {
  const company = companyName ?? "Đơn vị của bạn";
  switch (role) {
    case "ADMIN":
      return {
        theme: "admin",
        roleTitle: "Admin",
        scopeLabel: "Toàn hệ thống",
        defaultPath: "/admin/dashboard",
        sessionGroupLabel: "Tài khoản cấp quản lý",
        navItems: [
          { path: "/admin/dashboard", label: "Tổng quan", icon: "chart" },
          { path: "/admin/sos", label: "Báo động SOS", icon: "bell" },
          { path: "/admin/change-requests", label: "Chờ duyệt", icon: "check" },
          { path: "/admin/companies", label: "Đơn vị vận tải", icon: "shield" },
          { path: "/admin/reports", label: "Báo cáo", icon: "doc" },
          {
            path: "/admin/users",
            label: "Tài khoản quản lý",
            icon: "users",
            also: ["/admin/sessions"],
          },
          { path: "/admin/audit-logs", label: "Nhật ký thay đổi", icon: "doc" },
        ],
      };
    case "MANAGER_CENTER":
      return {
        theme: "center",
        roleTitle: "Quản lý Trung tâm",
        scopeLabel: scopes.map((s) => CENTER_SCOPE_LABELS[s]).join(" · "),
        defaultPath: "/center/dashboard",
        sessionGroupLabel: "Mọi đơn vị, chỉ xem",
        navItems: ([
          { path: "/center/dashboard", label: "Tổng quan", icon: "chart" },
          { path: "/center/sos", label: "Báo động SOS", icon: "bell" },
          { section: "Khai thác", scope: "CENTER_OPS", path: "/center/routes", label: "Tuyến", icon: "shield" },
          { section: "Khai thác", scope: "CENTER_OPS", path: "/center/timetables", label: "Lịch chạy", icon: "cal" },
          { section: "Khai thác", scope: "CENTER_OPS", path: "/center/companies", label: "Đơn vị vận tải", icon: "shield" },
          { section: "Giá và thanh toán", scope: "CENTER_OPS", path: "/center/fares", label: "Giá và chính sách", icon: "money" },
          { section: "Giá và thanh toán", scope: "CENTER_OPS", path: "/center/payee-account", label: "Tài khoản nhận tiền", icon: "money" },
          { section: "Khách hàng và thẻ", scope: "CENTER_CARE", path: "/center/passengers", label: "Tra cứu khách hàng", icon: "users" },
          { section: "Khách hàng và thẻ", scope: "CENTER_CARE", path: "/center/blocked", label: "Thẻ, chặn, nợ", icon: "nfc", also: ["/center/cards"] },
          { section: "Khách hàng và thẻ", scope: "CENTER_CARE", path: "/center/concessions", label: "Hồ sơ ưu đãi", icon: "doc" },
          { section: "Khách hàng và thẻ", scope: "CENTER_CARE", path: "/center/ekyc", label: "Hậu kiểm CCCD", icon: "shield" },
          { section: "Xử lý và giám sát", scope: "CENTER_CARE", path: "/center/complaints", label: "Khiếu nại", icon: "bell" },
          { section: "Xử lý và giám sát", scope: "CENTER_CARE", path: "/center/feedback", label: "Phản ánh dịch vụ", icon: "bell" },
          { section: "Xử lý và giám sát", scope: "CENTER_CARE", path: "/center/review-flags", label: "Lượt nghi vấn", icon: "shield" },
          { path: "/center/reports", label: "Báo cáo", icon: "doc" },
          { section: "Nhân sự và máy", path: "/center/staff", label: "Nhân viên", icon: "users", group: "readonly" },
          { section: "Nhân sự và máy", path: "/center/devices", label: "Thiết bị", icon: "phone", group: "readonly" },
        ] as Array<NavItem & { scope?: CenterScope }>).filter((i) => !i.scope || scopes.includes(i.scope)),
      };
    case "MANAGER_COMPANY":
      return {
        theme: "light",
        roleTitle: "Quản lý đơn vị",
        scopeLabel: company,
        defaultPath: "/company/dashboard",
        sessionGroupLabel: "Nhân viên trong đơn vị",
        navItems: [
          { path: "/company/dashboard", label: "Tổng quan", icon: "chart" },
          { path: "/company/sos", label: "Báo động SOS", icon: "bell" },
          { section: "Điều hành ca", path: "/company/dispatch", label: "Điều độ", icon: "cal" },
          { section: "Điều hành ca", path: "/company/schedule", label: "Phân ca tuần", icon: "cal" },
          { section: "Điều hành ca", path: "/company/absences", label: "Đơn nghỉ", icon: "doc" },
          { section: "Điều hành ca", path: "/company/vehicles", label: "Danh sách xe", icon: "shield" },
          { section: "Tài chính", path: "/company/shifts", label: "Đối soát ca", icon: "money" },
          { section: "Tài chính", path: "/company/bank-deposits", label: "Nộp ngân hàng", icon: "money" },
          { section: "Tài chính", path: "/company/payroll", label: "Lương & đơn giá", icon: "money" },
          { section: "Nhân sự và máy", path: "/company/staff", label: "Nhân viên", icon: "users" },
          { section: "Nhân sự và máy", path: "/company/devices", label: "Thiết bị", icon: "phone" },
          { section: "Hỗ trợ và phản ánh", path: "/company/support", label: "Hỗ trợ", icon: "bell" },
          { section: "Hỗ trợ và phản ánh", path: "/company/feedback", label: "Phản ánh khách", icon: "bell" },
          { path: "/company/reports", label: "Báo cáo", icon: "chart" },
        ],
      };
    case "IT":
      return {
        theme: "it",
        roleTitle: "IT đơn vị",
        scopeLabel: company,
        defaultPath: "/it/support",
        sessionGroupLabel: "Nhân viên trong đơn vị",
        navItems: [
          { path: "/it/support", label: "Yêu cầu hỗ trợ", icon: "bell" },
          { path: "/it/staff", label: "Nhân viên", icon: "users", also: ["/it/sessions"] },
          { path: "/it/devices", label: "Thiết bị", icon: "phone" },
          { path: "/it/vehicles", label: "Danh sách xe", icon: "shield", group: "readonly" },
          { path: "/it/audit-logs", label: "Nhật ký đơn vị", icon: "doc" },
        ],
      };
  }
}

function roleName(r: RoleGrant): string {
  if (r.role === "ADMIN") return "Admin";
  if (r.role === "MANAGER") {
    if (r.scope === "COMPANY" || !r.scope) return "Quản lý đơn vị";
    return `Trung tâm (${CENTER_SCOPE_LABELS[r.scope]})`;
  }
  if (r.role === "IT") return "IT đơn vị";
  if (r.role === "CREW") return "Nhân viên xe";
  if (r.role === "CASHIER") return "Thu ngân";
  return "Khách hàng";
}

export function formatRoleGrants(roles: RoleGrant[]): string {
  return roles.map(roleName).join(", ");
}

/** Dạng trong bảng: "Thu ngân, nhân viên xe". */
export function formatRoleList(roles: RoleGrant[]): string {
  return roles
    .map(roleName)
    .map((name, i) => (i && !/^(IT|Admin|Quản lý|Trung tâm)/.test(name) ? lowerFirst(name) : name))
    .join(", ");
}

export function userStatusMeta(
  status: UserStatus,
  forStaff = false,
): { label: string; tone: BadgeTone } {
  switch (status) {
    case "ACTIVE":
      return { label: forStaff ? "Đang làm" : "Đang dùng", tone: "tot" };
    case "PENDING":
      return { label: "Chờ xác nhận", tone: "cho" };
    case "LOCKED":
      return { label: "Đã khóa", tone: "trung-tinh" };
    case "DELETED":
      return { label: "Đã nghỉ", tone: "xau" };
  }
}

export function deviceKindLabel(kind: DeviceKind): string {
  switch (kind) {
    case "POS":
      return "Máy POS";
    case "EXIT_READER":
      return "Đầu đọc cửa ra";
    case "COUNTER":
      return "Máy quầy";
    case "PASSENGER_PHONE":
      return "Điện thoại khách";
    case "STAFF_PHONE":
      return "Điện thoại nhân viên";
  }
}

export function deviceStatusMeta(
  status: DeviceStatus,
  suspicious = false,
): { label: string; tone: BadgeTone } {
  if (suspicious && status === "ACTIVE") return { label: "Nghi vấn", tone: "xau" };
  switch (status) {
    case "PENDING":
      return { label: "Chờ duyệt", tone: "cho" };
    case "ACTIVE":
      return { label: "Đang dùng", tone: "tot" };
    case "REJECTED":
      return { label: "Từ chối", tone: "xau" };
    case "REVOKED":
      return { label: "Đã thu hồi", tone: "trung-tinh" };
  }
}
