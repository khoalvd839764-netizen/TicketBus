import React, { useCallback, useState } from "react";
import type { ChangeKind, ChangeRequestItem, ChangeStatus } from "@ticketbus/api-client";
import {
  Badge,
  Button,
  DataTable,
  ListState,
  PageHeader,
  Tabs,
  type BadgeTone,
  type Column,
} from "../components";
import { policyName } from "../features/policies";
import { useAuth } from "../features/auth/AuthContext";
import { formatDayTime } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";

export interface ChangeRequestsPageProps {
  onNavigate: (path: string) => void;
}

const KIND_LABEL: Record<ChangeKind, string> = {
  FARE: "Bảng giá",
  POLICY: "Chính sách",
  ROUTE: "Tuyến xe",
  COMPANY: "Đơn vị vận tải",
  REFUND: "Hoàn tiền",
  PAYEE: "Tài khoản nhận tiền",
};

const STATUS_META: Record<ChangeStatus, { label: string; tone: BadgeTone }> = {
  DRAFT: { label: "Bản nháp", tone: "trung-tinh" },
  PENDING: { label: "Chờ duyệt", tone: "cho" },
  APPROVED: { label: "Đã duyệt", tone: "tot" },
  REJECTED: { label: "Từ chối", tone: "xau" },
  CANCELLED: { label: "Đã rút lại", tone: "trung-tinh" },
};

const TABS: Array<{ value: string; label: string }> = [
  { value: "PENDING", label: "Chờ duyệt" },
  { value: "APPROVED", label: "Đã duyệt" },
  { value: "REJECTED", label: "Từ chối" },
  { value: "", label: "Tất cả" },
];

export function summarizeChangeTitle(r: ChangeRequestItem): string {
  if (r.kind === "PAYEE") return "Đổi tài khoản nhận tiền";
  if (r.kind === "REFUND") {
    const amt = Number((r.after as { refund_amount?: number } | null)?.refund_amount ?? 0);
    return `Hoàn tiền khiếu nại ${amt > 0 ? `${amt.toLocaleString("vi-VN")}đ` : ""}`.trim();
  }
  if (r.kind === "FARE") {
    const name = String((r.after as { name?: string } | null)?.name ?? (r.before as { name?: string } | null)?.name ?? r.target_key);
    return r.target_key.startsWith("fare_group:new:") ? `Thêm nhóm giá: ${name}` : `Đổi giá: ${name}`;
  }
  if (r.kind === "POLICY") {
    const key = String((r.after as { key?: string } | null)?.key ?? r.target_key.replace(/^policy:/, ""));
    return `Chính sách: ${policyName(key)}`;
  }
  if (r.kind === "ROUTE") {
    const ref = String((r.after as { ref?: string } | null)?.ref ?? (r.before as { ref?: string } | null)?.ref ?? r.target_key);
    return `Thay đổi tuyến ${ref}`;
  }
  return r.reason || r.target_key;
}

export function ChangeRequestsPage({ onNavigate }: ChangeRequestsPageProps) {
  const { api } = useAuth();
  const [statusFilter, setStatusFilter] = useState<string>("PENDING");
  const [kindFilter, setKindFilter] = useState<ChangeKind | "">("");

  const list = usePagedList<ChangeRequestItem>(
    useCallback(
      (cursor) =>
        api.listChangeRequests({
          status: statusFilter || undefined,
          kind: kindFilter || undefined,
          limit: PAGE_SIZE,
          cursor,
        }),
      [api, statusFilter, kindFilter],
    ),
  );

  const cols: Column<ChangeRequestItem>[] = [
    {
      key: "title",
      header: "Nội dung",
      width: 340,
      render: (r) => <strong>{summarizeChangeTitle(r)}</strong>,
    },
    {
      key: "kind",
      header: "Loại",
      width: 150,
      render: (r) => KIND_LABEL[r.kind] ?? r.kind,
    },
    {
      key: "creator",
      header: "Người soạn",
      width: 180,
      render: (r) => r.created_by_name || r.created_by.slice(0, 8),
    },
    {
      key: "eff",
      header: "Hiệu lực",
      width: 160,
      render: (r) =>
        r.kind === "REFUND"
          ? "Ngay khi duyệt"
          : r.effective_from
            ? r.effective_from.split("-").reverse().join("/")
            : "—",
    },
    {
      key: "status",
      header: "Trạng thái",
      width: 130,
      render: (r) => {
        const meta = STATUS_META[r.status] ?? { label: r.status, tone: "trung-tinh" as BadgeTone };
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    {
      key: "act",
      header: "",
      width: 140,
      align: "right",
      render: (r) => (
        <Button
          size="table"
          variant={r.status === "PENDING" ? "primary" : "secondary"}
          onClick={() => onNavigate(`/admin/change-requests/${r.id}`)}
        >
          Xem
        </Button>
      ),
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="aa2-title">
      <PageHeader
        id="aa2-title"
        title="Chờ duyệt"
        subtitle="Thay đổi do Quản lý Trung tâm soạn"
      >
        <select
          className="tb-select"
          style={{ maxWidth: 210 }}
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as ChangeKind | "")}
          aria-label="Lọc loại thay đổi"
        >
          <option value="">Mọi loại thay đổi</option>
          {(Object.keys(KIND_LABEL) as ChangeKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <Tabs label="Trạng thái yêu cầu" items={TABS} value={statusFilter} onChange={setStatusFilter} />
      </PageHeader>

      <ListState
        list={{ ...list, loading: list.loading && !list.items.length }}
        emptyTitle="Không có yêu cầu thay đổi nào."
      >
        <DataTable
          className="tb-table--r68"
          columns={cols}
          rows={list.items}
          caption="Danh sách yêu cầu thay đổi chờ duyệt"
        />
      </ListState>
      {list.items.length > 0 ? (
        <p className="tb-muted" style={{ marginTop: 12 }}>
          Cập nhật gần nhất: {formatDayTime(list.items[0].created_at ?? new Date().toISOString())}
        </p>
      ) : null}
    </section>
  );
}
