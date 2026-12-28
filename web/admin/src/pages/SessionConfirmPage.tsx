import React from "react";
import { Button, Icon } from "../components";
import { ROLE_ICON } from "../components/Sidebar";
import { AuthShell } from "../features/auth/AuthShell";
import { useAuth } from "../features/auth/AuthContext";
import { centerScopes, getRoleMeta } from "../features/auth/roles";
import { formatDateTime } from "../features/format";

export function SessionConfirmPage({
  onEnter,
  onWrongCompany,
}: {
  onEnter: () => void;
  onWrongCompany: () => void;
}) {
  const { adminMe, primaryRole, confirmSession, logout } = useAuth();
  if (!adminMe || !primaryRole) return null;

  const meta = getRoleMeta(primaryRole, adminMe.company?.name ?? null, centerScopes(adminMe.session.roles));
  const centerRole = primaryRole === "MANAGER_CENTER";
  const companyRole = primaryRole === "MANAGER_COMPANY" || primaryRole === "IT";
  const rows: Array<[string, string]> = [
    ["Người dùng", adminMe.session.full_name || adminMe.session.phone_masked],
    [
      "Nhóm nhân viên",
      companyRole && adminMe.staff_count !== null
        ? `${adminMe.staff_count} người của ${adminMe.company?.name ?? "đơn vị"}`
        : meta.sessionGroupLabel,
    ],
    ["Thiết bị", adminMe.session.device_label || "Trình duyệt Web"],
    ["Vào lúc", formatDateTime(adminMe.session.last_seen_at)],
    ["Phiên tự hết sau", "8 giờ"],
  ];

  return (
    <AuthShell>
      <h1 className="tb-auth-title">Xác nhận phiên làm việc</h1>
      <p className="tb-auth-subtitle">Kiểm tra đúng người, đúng đơn vị rồi mới vào</p>
      <section
        className={`tb-session-card tb-session-card--${meta.theme}`}
        aria-label="Thông tin phiên làm việc"
      >
        <div className="tb-session-head">
          <div className="tb-session-icon">
            <Icon name={ROLE_ICON[meta.theme]} size={28} />
          </div>
          <div>
            {/* Trung tâm: tên vai trò mới phân biệt hai người, nên đứng trên */}
            <div className="tb-session-scope">{centerRole ? meta.roleTitle : meta.scopeLabel}</div>
            <div className="tb-session-role">{centerRole ? meta.scopeLabel : meta.roleTitle}</div>
          </div>
        </div>
        <dl>
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <div className="tb-stack">
        <Button
          size="lg"
          fullWidth
          autoFocus
          onClick={() => {
            confirmSession();
            onEnter();
          }}
        >
          Đúng, vào làm việc
        </Button>
        <Button
          variant="secondary"
          size="lg"
          fullWidth
          onClick={() => (companyRole ? onWrongCompany() : void logout())}
        >
          {companyRole ? "Không phải đơn vị của tôi" : "Không phải tài khoản của tôi"}
        </Button>
      </div>
    </AuthShell>
  );
}
