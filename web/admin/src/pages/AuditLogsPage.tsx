import React, { useCallback, useState } from "react";
import type { AuditLogItem } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  DataTable,
  FormField,
  ListState,
  PageHeader,
  ShortRef,
  Tabs,
  type BadgeTone,
  type Column,
} from "../components";
import { auditDiffRows, auditSummary } from "../features/auditDiff";
import { auditActionLabel, auditEntityLabel } from "../features/auditLabels";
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

function summarizeDiff(item: AuditLogItem): React.ReactNode {
  if (item.reason) return item.reason;
  if (item.reference) return <ShortRef value={item.reference} prefix="Mã tham chiếu:" />;
  return auditSummary(item) || "—";
}

export function AuditLogsPage() {
  const { api } = useAuth();
  const [entityTab, setEntityTab] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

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

  const expandedItem = expandedId ? list.items.find((i) => i.id === expandedId) ?? null : null;

  const cols: Column<AuditLogItem>[] = [
    { key: "at", header: "Lúc", width: 145, render: (r) => formatDayTime(r.at) },
    {
      key: "actor",
      header: "Người làm",
      width: 190,
      render: (r) => <strong>{r.actor_name || (r.actor_id ? r.actor_id.slice(0, 8) : "Hệ thống")}</strong>,
    },
    { key: "action", header: "Nội dung", width: 225, render: (r) => auditActionLabel(r.action) },
    { key: "diff", header: "Thay đổi / lý do", width: 265, render: (r) => summarizeDiff(r) },
    {
      key: "entity",
      header: "Đối tượng",
      width: 155,
      render: (r) => <Badge plain tone={actionTone(r.action)}>{auditEntityLabel(r.entity)}</Badge>,
    },
    {
      key: "detail",
      header: "Chi tiết",
      width: 110,
      render: (r) => {
        const hasDiff = Boolean(r.before || r.after);
        if (!hasDiff) return <span className="tb-muted">—</span>;
        const open = expandedId === r.id;
        return (
          <Button
            size="table"
            variant="secondary"
            aria-expanded={open}
            onClick={() => setExpandedId(open ? null : r.id)}
          >
            {open ? "Ẩn" : "Xem"}
          </Button>
        );
      },
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="aa8-title">
      <PageHeader
        id="aa8-title"
        title="Nhật ký thay đổi"
        subtitle="Ai đổi gì, lúc nào, trên toàn hệ thống"
      >
        <Tabs label="Nhóm nhật ký" items={TABS} value={entityTab} onChange={(next) => { setEntityTab(next); setExpandedId(null); }} />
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

      {expandedItem ? (
        <div className="tb-audit-detail" role="region" aria-label="Chi tiết thay đổi nhật ký">
          <div className="tb-audit-detail-head">
            <div>
              <strong>{auditActionLabel(expandedItem.action)}</strong>{" "}
              <span className="tb-muted">
                · {auditEntityLabel(expandedItem.entity)} · {formatDayTime(expandedItem.at)}
              </span>
            </div>
            <Button size="table" variant="secondary" onClick={() => setExpandedId(null)}>
              Đóng
            </Button>
          </div>
          {expandedItem.reason ? <p className="tb-audit-reason">Lý do: {expandedItem.reason}</p> : null}
          <div className="tb-table-wrap">
            <table className="tb-cr-diff-table">
              <caption className="tb-sr-only">So sánh trước và sau</caption>
              <thead>
                <tr>
                  <th scope="col">Hạng mục</th>
                  <th scope="col">Trước</th>
                  <th scope="col">Sau</th>
                </tr>
              </thead>
              <tbody>
                {auditDiffRows(expandedItem).map((row) => (
                  <tr key={row.key} className={row.changed ? "tb-cr-row--changed" : ""}>
                    <td className="tb-cr-col-label">{row.label}</td>
                    <td className="tb-cr-col-before">{row.before}</td>
                    <td className="tb-cr-col-after">{row.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <ListState
        list={{ ...list, loading: list.loading && !list.items.length }}
        emptyTitle="Chưa có bản ghi nhật ký phù hợp."
      >
        <DataTable className="tb-table--r68" columns={cols} rows={list.items} caption="Nhật ký thay đổi hệ thống" />
      </ListState>
    </section>
  );
}
