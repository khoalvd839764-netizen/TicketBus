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
    case "MANAGER_CENTER": {
      const hasOps = scopes.includes("CENTER_OPS");
      const hasCare = scopes.includes("CENTER_CARE");
      const hasBoth = hasOps && hasCare;
      const roleTitle = hasBoth
        ? "Quản lý Trung tâm"
        : hasCare
          ? "Quản lý Vé và khách hàng"
          : "Quản lý Khai thác";
      const scopeLabel = hasBoth ? "Khai thác · Vé và khách hàng" : "Trung tâm, toàn hệ thống";
      const theme: SidebarTheme = !hasOps && hasCare ? "care" : "center";
      const homeLabel = hasBoth ? "Trang chủ" : hasCare ? "Việc chờ" : "Hôm nay";
      const opsGroup = hasBoth ? "Khai thác" : undefined;
      const careGroup = hasBoth ? "Vé và khách hàng" : undefined;

      const opsItems: NavItem[] = hasOps
        ? [
            { section: "Tuyến và lịch", groupLabel: opsGroup, path: "/center/routes", label: "Tuyến", icon: "shield" },
            { section: "Tuyến và lịch", groupLabel: opsGroup, path: "/center/timetables", label: "Lịch chạy", icon: "cal" },
            { section: "Tuyến và lịch", groupLabel: opsGroup, path: "/center/ops-settings", label: "Ngưỡng phân ca", icon: "cal" },
            { section: "Giá và thanh toán", groupLabel: opsGroup, path: "/center/fares", label: "Giá và chính sách", icon: "money" },
            { section: "Giá và thanh toán", groupLabel: opsGroup, path: "/center/payee-account", label: "Tài khoản nhận tiền", icon: "money" },
            { groupLabel: opsGroup, path: "/center/companies", label: "Đơn vị vận tải", icon: "shield" },
            { groupLabel: opsGroup, path: "/center/requests", label: "Yêu cầu đã gửi", icon: "check" },
            { groupLabel: opsGroup, path: "/center/ops-referrals", label: "Từ khiếu nại", icon: "bell" },
          ]
        : [];

      const careItems: NavItem[] = hasCare
        ? [
            { groupLabel: careGroup, path: "/center/complaints", label: "Khiếu nại", icon: "bell" },
            { groupLabel: careGroup, path: "/center/review-flags", label: "Lượt nghi vấn", icon: "shield" },
            { section: "Khách và thẻ", groupLabel: careGroup, path: "/center/passengers", label: "Tra cứu khách", icon: "users" },
            { section: "Khách và thẻ", groupLabel: careGroup, path: "/center/blocked", label: "Thẻ, chặn, nợ", icon: "nfc", also: ["/center/cards"] },
            { section: "Duyệt hồ sơ", groupLabel: careGroup, path: "/center/concessions", label: "Ưu đãi HSSV", icon: "doc" },
            { section: "Duyệt hồ sơ", groupLabel: careGroup, path: "/center/ekyc", label: "CCCD", icon: "shield" },
            { groupLabel: careGroup, path: "/center/feedback", label: "Phản ánh dịch vụ", icon: "bell" },
          ]
        : [];

      const commonTail: NavItem[] = [
        { path: "/center/reports", label: "Báo cáo", icon: "doc" },
        { path: "/center/audit-logs", label: "Nhật ký thay đổi", icon: "doc" },
      ];

      return {
        theme,
        roleTitle,
        scopeLabel,
        defaultPath: "/center/dashboard",
        sessionGroupLabel: "Toàn hệ thống",
        navItems: [
          { path: "/center/dashboard", label: homeLabel, icon: "chart" },
          { path: "/center/sos", label: "Báo động SOS", icon: "bell" },
          ...opsItems,
          ...careItems,
          ...commonTail,
        ],
      };
    }
    case "MANAGER_COMPANY":
      return {
        theme: "light",
        roleTitle: "Quản lý đơn vị",
        scopeLabel: company,
        defaultPath: "/company/dashboard",
        sessionGroupLabel: "Nhân viên trong đơn vị",
        navItems: [
          { section: "Tổng quan", path: "/company/dashboard", label: "Hôm nay", icon: "chart" },
          { section: "Tổng quan", path: "/company/reports", label: "Báo cáo", icon: "doc" },
          { path: "/company/sos", label: "Báo động SOS", icon: "bell" },
          { section: "Điều độ", path: "/company/dispatch", label: "Trong ngày", icon: "cal" },
          { section: "Điều độ", path: "/company/schedule", label: "Phân ca tuần", icon: "cal" },
          { section: "Điều độ", path: "/company/absences", label: "Đơn nghỉ", icon: "doc" },
          { section: "Tiền ca", path: "/company/shifts", label: "Đối soát", icon: "money" },
          { section: "Tiền ca", path: "/company/bank-deposits", label: "Nộp ngân hàng", icon: "money" },
          { path: "/company/payroll", label: "Lương", icon: "money" },
          { path: "/company/staff", label: "Nhân viên", icon: "users" },
          { section: "Xe và máy", path: "/company/vehicles", label: "Danh sách xe", icon: "shield" },
          { section: "Xe và máy", path: "/company/devices", label: "Thiết bị", icon: "phone" },
          { section: "Hỗ trợ, phản ánh", path: "/company/support", label: "Hỗ trợ", icon: "bell" },
          { section: "Hỗ trợ, phản ánh", path: "/company/feedback", label: "Phản ánh khách", icon: "bell" },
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
    if (r.scope === "CENTER_OPS") return "Quản lý Khai thác";
    if (r.scope === "CENTER_CARE") return "Quản lý Vé và khách hàng";
    return `Trung tâm (${CENTER_SCOPE_LABELS[r.scope]})`;
  }
  if (r.role === "IT") return "IT đơn vị";
  if (r.role === "CREW") return "Nhân viên xe";
  if (r.role === "CASHIER") return "Thu ngân";
  return "Khách hàng";
}

export function formatRoleGrants(roles: RoleGrant[]): string {
  const cScopes = centerScopes(roles);
  if (cScopes.length === 2 && roles.every((r) => r.role === "MANAGER" && (r.scope === "CENTER_OPS" || r.scope === "CENTER_CARE"))) {
    return "Quản lý Trung tâm (Khai thác · Vé và khách hàng)";
  }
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
    case "SUSPENDED":
      return { label: "Tạm khóa", tone: "cho" };
    case "REJECTED":
      return { label: "Từ chối", tone: "xau" };
    case "REVOKED":
      return { label: "Đã thu hồi", tone: "trung-tinh" };
  }
}
