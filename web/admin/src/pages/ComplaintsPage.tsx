import React, { useCallback, useState } from "react";
import type { AdminComplaintSummary, ComplaintStatus } from "@ticketbus/api-client";
import {
  Badge,
  Button,
  DataTable,
  ListState,
  PageHeader,
  Tabs,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { formatDayTime } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";

export interface ComplaintsPageProps {
  onNavigate: (path: string) => void;
}

const REASON_LABEL: Record<string, string> = {
  DOUBLE_CHARGE: "Bị trừ hai lần",
  WRONG_FARE: "Sai giá hoặc thiếu ưu đãi",
  NO_EXIT_REFUND: "Đã xuống mà chưa được hoàn",
  NOT_MY_TRIP: "Không đi chuyến này",
  OTHER: "Khác",
};

const TABS: Array<{ value: ComplaintStatus; label: string }> = [
  { value: "OPEN", label: "Mới" },
  { value: "WAITING_ADMIN", label: "Chờ Admin" },
  { value: "ACCEPTED", label: "Đã hoàn" },
  { value: "REJECTED", label: "Từ chối" },
];

function deadlineBadge(dueAt: string | null, status: ComplaintStatus): React.ReactNode {
  if (!dueAt || status === "ACCEPTED" || status === "REJECTED") return null;
  const diffMs = Date.parse(dueAt) - Date.now();
  if (Number.isNaN(diffMs)) return null;
  if (diffMs < 0) {
    const hrs = Math.max(1, Math.floor(-diffMs / 3600_000));
    return <Badge tone="xau">Quá hạn {hrs} giờ</Badge>;
  }
  if (diffMs <= 24 * 3600_000) {
    const hrs = Math.max(1, Math.ceil(diffMs / 3600_000));
    return <Badge tone="cho">Còn {hrs} giờ</Badge>;
  }
  return null;
}

export function ComplaintsPage({ onNavigate }: ComplaintsPageProps) {
  const { api } = useAuth();
  const [status, setStatus] = useState<ComplaintStatus>("OPEN");

  const list = usePagedList<AdminComplaintSummary>(
    useCallback(
      (cursor) => api.listAdminComplaints({ status, limit: PAGE_SIZE, cursor }),
      [api, status],
    ),
  );

  const cols: Column<AdminComplaintSummary>[] = [
    { key: "num", header: "Số", width: 90, render: (r) => <strong className="tb-num">#{r.number}</strong> },
    { key: "user", header: "Khách", width: 150, render: (r) => r.user_phone_masked },
    { key: "reason", header: "Lý do", width: 220, render: (r) => REASON_LABEL[r.reason] ?? r.reason },
    { key: "cnt", header: "Số lượt", width: 80, align: "right", render: (r) => <span className="tb-num">{r.scan_count}</span> },
    { key: "channel", header: "Gửi qua", width: 90, render: (r) => (r.channel === "COUNTER" ? "Quầy" : "App") },
    {
      key: "due",
      header: "Hạn trả lời",
      width: 170,
      render: (r) => (
        <div style={{ display: "grid", gap: 4 }}>
          <span>{r.due_at ? formatDayTime(r.due_at) : "—"}</span>
          {deadlineBadge(r.due_at, r.status)}
        </div>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      width: 160,
      render: (r) => (
        <div style={{ display: "grid", gap: 4 }}>
          <Badge
            tone={
              r.admin_returned
                ? "xau"
                : r.status === "ACCEPTED"
                  ? "tot"
                  : r.status === "WAITING_ADMIN"
                    ? "cho"
                    : r.status === "REJECTED"
                      ? "xau"
                      : "trung-tinh"
            }
          >
            {r.admin_returned
              ? "Admin trả lại"
              : r.status === "OPEN"
                ? "Mới"
                : r.status === "WAITING_ADMIN"
                  ? "Chờ Admin"
                  : r.status === "ACCEPTED"
                    ? "Đã hoàn"
                    : "Từ chối"}
          </Badge>
          {r.admin_returned && r.admin_reject_reason ? (
            <span className="tb-muted" style={{ fontSize: 12 }}>
              {r.admin_reject_reason}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: "act",
      header: "",
      width: 100,
      align: "right",
      render: (r) => (
        <Button size="table" variant={r.status === "OPEN" ? "primary" : "secondary"} onClick={() => onNavigate(`/center/complaints/${r.id}`)}>
          Mở
        </Button>
      ),
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="complaints-title">
      <PageHeader id="complaints-title" title="Khiếu nại" subtitle={`${list.items.length} khiếu nại · sắp theo hạn trả lời`}>
        <Tabs label="Trạng thái khiếu nại" items={TABS} value={status} onChange={setStatus} />
      </PageHeader>

      <ListState
        list={{ ...list, loading: list.loading && !list.items.length }}
        emptyTitle="Không có khiếu nại nào trong mục này."
      >
        <DataTable className="tb-table--r68" columns={cols} rows={list.items} caption="Danh sách khiếu nại" />
      </ListState>
    </section>
  );
}
