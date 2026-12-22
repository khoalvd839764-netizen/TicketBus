import React from "react";
import type { AdminSession } from "@ticketbus/api-client";
import { Badge, Button, PageHeader } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { formatRoleList } from "../features/auth/roles";
import { formatTime } from "../features/format";
import { SessionList } from "../features/sessions/SessionList";

function shiftText(s: AdminSession): string {
  const shift = s.shift_match;
  if (!shift) return "—";
  const where = shift.route_ref ? `tuyến ${shift.route_ref}` : shift.counter_location;
  return [`Ca ${formatTime(shift.start_at)}`, where].filter(Boolean).join(", ");
}

export function ItSessionsPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { adminMe } = useAuth();
  return (
    <section className="tb-page" aria-labelledby="af9-title">
      <PageHeader
        id="af9-title"
        title="Phiên đang mở"
        subtitle={`Nhân viên ${adminMe?.company?.name ?? "đơn vị"} đang đăng nhập trên máy nào`}
      >
        <Button variant="secondary" onClick={() => onNavigate("/it/staff")}>
          Quay lại
        </Button>
      </PageHeader>
      <SessionList
        caption="Phiên đăng nhập nhân viên của đơn vị"
        stats={(items) => [
          ["Phiên đang mở", items.length],
          ["Trên máy POS", items.filter((s) => s.client === "pos").length],
          ["Trên máy quầy", items.filter((s) => s.client === "counter").length],
          ["Cần kiểm tra", items.filter((s) => s.multi_device).length],
        ]}
        columns={[
          {
            key: "user",
            header: "Nhân viên",
            width: 174,
            render: (s) => (
              <>
                <strong>{s.full_name || s.phone_masked}</strong>
                <div className="tb-muted">{formatRoleList(s.roles)}</div>
              </>
            ),
          },
          { key: "company", header: "Đơn vị", width: 160, render: (s) => s.company_name || "—" },
          {
            key: "device",
            header: "Máy",
            width: 160,
            render: (s) => s.device_label || "Chưa đặt tên",
          },
          { key: "in", header: "Vào lúc", width: 90, render: (s) => formatTime(s.created_at) },
          { key: "shift", header: "Phiên khớp với", width: 260, render: shiftText },
          {
            key: "state",
            header: "Tình trạng",
            width: 140,
            render: (s) =>
              s.multi_device ? (
                <Badge tone="xau">Hai máy</Badge>
              ) : s.shift_match ? (
                <Badge tone="tot">Đúng ca</Badge>
              ) : (
                <Badge tone="cho">Ngoài ca</Badge>
              ),
          },
        ]}
      />
    </section>
  );
}
