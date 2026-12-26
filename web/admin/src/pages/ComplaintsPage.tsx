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
  { value: "OPEN", label: "Mới (AC9)" },
  { value: "WAITING_ADMIN", label: "Chờ Admin (AC15)" },
  { value: "ACCEPTED", label: "Đã xong (AC16)" },
];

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
    { key: "user", header: "Khách", width: 170, render: (r) => r.user_phone_masked },
    { key: "reason", header: "Lý do", width: 240, render: (r) => REASON_LABEL[r.reason] ?? r.reason },
    { key: "cnt", header: "Số lượt", width: 90, align: "right", render: (r) => <span className="tb-num">{r.scan_count}</span> },
    { key: "channel", header: "Gửi qua", width: 110, render: (r) => (r.channel === "COUNTER" ? "Quầy" : "App") },
    {
      key: "due",
      header: "Hạn trả lời",
      width: 150,
      render: (r) => (r.due_at ? formatDayTime(r.due_at) : "—"),
    },
    {
      key: "status",
      header: "Trạng thái",
      width: 120,
      render: (r) => (
        <Badge tone={r.status === "ACCEPTED" ? "tot" : r.status === "WAITING_ADMIN" ? "cho" : r.status === "REJECTED" ? "xau" : "trung-tinh"}>
          {r.status === "OPEN" ? "Mới" : r.status === "WAITING_ADMIN" ? "Chờ Admin" : r.status === "ACCEPTED" ? "Đã hoàn" : "Từ chối"}
        </Badge>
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
    <section className="tb-page" aria-labelledby="ac9-title">
      <PageHeader id="ac9-title" title="Khiếu nại" subtitle={`${list.items.length} khiếu nại`}>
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
