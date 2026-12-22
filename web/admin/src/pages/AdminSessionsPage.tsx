import React from "react";
import type { AdminSession } from "@ticketbus/api-client";
import { Badge, Button, PageHeader } from "../components";
import { formatRoleList } from "../features/auth/roles";
import { formatTime } from "../features/format";
import { SessionList } from "../features/sessions/SessionList";

export function AdminSessionsPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <section className="tb-page" aria-labelledby="aa18-title">
      <PageHeader
        id="aa18-title"
        title="Phiên đang mở"
        subtitle="Tài khoản cấp quản lý trên toàn hệ thống"
      >
        <Button variant="secondary" onClick={() => onNavigate("/admin/users")}>
          Quay lại
        </Button>
      </PageHeader>
      <SessionList
        caption="Phiên đăng nhập quản lý đang mở"
        stats={(items) => [
          ["Phiên đang mở", items.length],
          ["Của Trung tâm", items.filter((s) => !s.company_id).length],
          ["Của đơn vị vận tải", items.filter((s) => s.company_id).length],
          ["Cần kiểm tra", items.filter((s) => s.multi_device).length],
        ]}
        columns={[
          {
            key: "user",
            header: "Người dùng",
            width: 218,
            render: (s: AdminSession) => (
              <>
                <strong>{s.full_name || s.phone_masked}</strong>
                <div className="tb-muted">{formatRoleList(s.roles)}</div>
              </>
            ),
          },
          {
            key: "company",
            header: "Thuộc về",
            width: 184,
            render: (s) => s.company_name || "Trung tâm",
          },
          {
            key: "device",
            header: "Thiết bị",
            width: 212,
            render: (s) => s.device_label || "Trình duyệt Web",
          },
          { key: "in", header: "Vào lúc", width: 104, render: (s) => formatTime(s.created_at) },
          { key: "out", header: "Hết phiên", width: 114, render: (s) => formatTime(s.expires_at) },
          {
            key: "state",
            header: "Tình trạng",
            width: 152,
            render: (s) =>
              s.is_current ? (
                <Badge tone="trung-tinh">Phiên này</Badge>
              ) : s.multi_device ? (
                <Badge tone="xau">Hai máy</Badge>
              ) : (
                <Badge tone="tot">Bình thường</Badge>
              ),
          },
        ]}
      />
    </section>
  );
}
