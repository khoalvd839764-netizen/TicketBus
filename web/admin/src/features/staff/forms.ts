import type { CreateUserRequest, RoleGrant } from "@ticketbus/api-client";

export type ManagerChoice =
  | "MANAGER_COMPANY"
  | "IT"
  | "CENTER_OPS"
  | "CENTER_CARE"
  | "CENTER_BOTH"
  | "ADMIN";

export interface ManagerRoleOption {
  key: ManagerChoice;
  title: string;
  desc: string;
  grants: RoleGrant[];
  needsCompany: boolean;
  needsSecondAdmin: boolean;
}

export const MANAGER_ROLE_OPTIONS: ManagerRoleOption[] = [
  {
    key: "MANAGER_COMPANY",
    title: "Quản lý đơn vị",
    desc: "Phân ca, điều độ, đối soát tiền, lương của một đơn vị vận tải.",
    grants: [{ role: "MANAGER", scope: "COMPANY" }],
    needsCompany: true,
    needsSecondAdmin: false,
  },
  {
    key: "IT",
    title: "IT đơn vị",
    desc: "Tài khoản nhân viên, thiết bị, yêu cầu hỗ trợ của một đơn vị vận tải.",
    grants: [{ role: "IT", scope: null }],
    needsCompany: true,
    needsSecondAdmin: false,
  },
  {
    key: "CENTER_OPS",
    title: "Trung tâm, Khai thác",
    desc: "Đơn vị vận tải, tuyến, giá, lịch chạy, tài khoản nhận tiền.",
    grants: [{ role: "MANAGER", scope: "CENTER_OPS" }],
    needsCompany: false,
    needsSecondAdmin: true,
  },
  {
    key: "CENTER_CARE",
    title: "Trung tâm, Vé và khách hàng",
    desc: "Khiếu nại, hoàn tiền, nợ, thẻ, hồ sơ ưu đãi, lượt nghi vấn.",
    grants: [{ role: "MANAGER", scope: "CENTER_CARE" }],
    needsCompany: false,
    needsSecondAdmin: true,
  },
  {
    key: "CENTER_BOTH",
    title: "Trung tâm, cả hai phạm vi",
    desc: "Dùng khi Trung tâm ít người.",
    grants: [
      { role: "MANAGER", scope: "CENTER_OPS" },
      { role: "MANAGER", scope: "CENTER_CARE" },
    ],
    needsCompany: false,
    needsSecondAdmin: true,
  },
  {
    key: "ADMIN",
    title: "Admin",
    desc: "Duyệt thay đổi, xem báo cáo, quản lý tài khoản cấp quản lý.",
    grants: [{ role: "ADMIN", scope: null }],
    needsCompany: false,
    needsSecondAdmin: true,
  },
];

export const managerRole = (choice: ManagerChoice) =>
  MANAGER_ROLE_OPTIONS.find((o) => o.key === choice)!;

export function choiceFromRoles(roles: RoleGrant[]): ManagerChoice {
  if (roles.some((r) => r.role === "ADMIN")) return "ADMIN";
  const ops = roles.some((r) => r.scope === "CENTER_OPS");
  const care = roles.some((r) => r.scope === "CENTER_CARE");
  if (ops && care) return "CENTER_BOTH";
  if (ops) return "CENTER_OPS";
  if (care) return "CENTER_CARE";
  if (roles.some((r) => r.role === "IT")) return "IT";
  return "MANAGER_COMPANY";
}

export function staffGrants(crew: boolean, cashier: boolean): RoleGrant[] {
  const roles: RoleGrant[] = [];
  if (crew) roles.push({ role: "CREW", scope: null });
  if (cashier) roles.push({ role: "CASHIER", scope: null });
  return roles;
}

/** Không bao giờ gửi mật khẩu: người dùng tự đặt qua link (hợp đồng mốc 1). */
export function buildCreateRequest(input: {
  fullName: string;
  phone: string;
  roles: RoleGrant[];
  companyId?: string;
}): CreateUserRequest {
  return {
    full_name: input.fullName.trim(),
    phone: input.phone.trim(),
    roles: input.roles,
    ...(input.companyId ? { company_id: input.companyId } : {}),
  };
}

/** Lý do gửi server từ lựa chọn và ghi chú; null = còn thiếu. */
export function buildReason(choice: string, note: string): string | null {
  const extra = note.trim();
  if (choice === "Lý do khác") return extra || null;
  return extra ? `${choice} — ${extra}` : choice;
}
