import React, { useCallback, useState } from "react";
import type { AuditLogItem } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  DataTable,
  FormField,
  ListState,
  PageHeader,
  Tabs,
  type BadgeTone,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { formatDayTime } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";

const TABS: Array<{ value: string; label: string }> = [
  { value: "", label: "Tất cả" },
  { value: "CHANGE_REQUEST,FARE,POLICY", label: "Giá, chính sách" },
  { value: "ROUTE", label: "Tuyến" },
  { value: "USER,SESSION,DEVICE", label: "Tài khoản" },
];

function actionTone(action: string): BadgeTone {
  if (action.includes("APPROVE") || action.includes("CREATE") || action.includes("ACCEPT")) return "tot";
  if (action.includes("REJECT") || action.includes("LOCK") || action.includes("SUSPEND")) return "xau";
  if (action.includes("SUBMIT") || action.includes("ESCALATE")) return "cho";
  return "trung-tinh";
}

function summarizeDiff(item: AuditLogItem): string {
  if (item.reason) return item.reason;
  if (item.reference) return `Mã tham chiếu: ${item.reference}`;
  if (item.after) {
    const entries = Object.entries(item.after).slice(0, 2);
    return entries.map(([k, v]) => `${k}: ${String(v)}`).join(", ");
  }
  return "—";
}

export function AuditLogsPage() {
  const { api } = useAuth();
  const [entityTab, setEntityTab] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const list = usePagedList<AuditLogItem>(
    useCallback(
      (cursor) =>
        api.listAuditLogs({
          entity: entityTab || undefined,
          from: dateFrom || undefined,
          to: dateTo || undefined,
          limit: PAGE_SIZE,
          cursor,
        }),
      [api, entityTab, dateFrom, dateTo],
    ),
  );

  const cols: Column<AuditLogItem>[] = [
    { key: "at", header: "Lúc", width: 160, render: (r) => formatDayTime(r.at) },
    {
      key: "actor",
      header: "Người làm",
      width: 200,
      render: (r) => <strong>{r.actor_name || (r.actor_id ? r.actor_id.slice(0, 8) : "Hệ thống")}</strong>,
    },
    { key: "action", header: "Nội dung", width: 230, render: (r) => r.action },
    { key: "diff", header: "Thay đổi / lý do", width: 320, render: (r) => summarizeDiff(r) },
    {
      key: "entity",
      header: "Kết quả",
      width: 140,
      render: (r) => <Badge tone={actionTone(r.action)}>{r.entity}</Badge>,
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="aa8-title">
      <PageHeader
        id="aa8-title"
        title="Nhật ký thay đổi"
        subtitle="Ai đổi gì, lúc nào, trên toàn hệ thống"
      >
        <Tabs label="Nhóm nhật ký" items={TABS} value={entityTab} onChange={setEntityTab} />
      </PageHeader>

      <div style={{ display: "flex", gap: 16, alignItems: "end", flexWrap: "wrap", marginBottom: 16 }}>
        <AlertBanner tone="info">Nhật ký chỉ xem được, không ai sửa hay xóa. Dữ liệu nhạy cảm được tự động ẩn.</AlertBanner>
        <FormField id="aa8-from" label="Từ ngày">
          <input id="aa8-from" type="date" className="tb-input" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        </FormField>
        <FormField id="aa8-to" label="Đến ngày">
          <input id="aa8-to" type="date" className="tb-input" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </FormField>
      </div>

      <ListState
        list={{ ...list, loading: list.loading && !list.items.length }}
        emptyTitle="Chưa có bản ghi nhật ký phù hợp."
      >
        <DataTable className="tb-table--r68" columns={cols} rows={list.items} caption="Nhật ký thay đổi hệ thống" />
      </ListState>
    </section>
  );
}
