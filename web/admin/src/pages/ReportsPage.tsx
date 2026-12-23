import React, { useCallback, useState } from "react";
import type { ReportKind, ReportRows } from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  DataTable,
  LoadError,
  PageHeader,
  RoutePlate,
  StatPanel,
  StateView,
  Tabs,
  type Column,
  type Stat,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import {
  formatBigMoney,
  formatMoney,
  formatNumber,
  formatPercent,
  formatSignedMoney,
  todayIsoLocal,
} from "../features/format";
import { useResource } from "../features/list/useResource";
import { reportHeading, routeRefOf } from "../features/views";

export interface ReportsPageProps {
  mode: "admin" | "center" | "company";
}

type VisibleReportKind = Exclude<ReportKind, "offline">;
type Row<K extends VisibleReportKind> = ReportRows[K] & {
  id: string;
  label: string;
  total?: boolean;
};

const TABS: Array<{ value: VisibleReportKind; label: string }> = [
  { value: "revenue", label: "Doanh thu, lượt" },
  { value: "debt", label: "Nợ, thất thu" },
  { value: "reconciliation", label: "Đối soát tiền" },
];

const fig = (text: string) => <span className="tb-fig">{text}</span>;

export function ReportsPage({ mode }: ReportsPageProps) {
  const { api, adminMe } = useAuth();
  const [kind, setKind] = useState<VisibleReportKind>("revenue");
  const today = todayIsoLocal();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [groupBy, setGroupBy] = useState<"company" | "route">(
    mode === "company" ? "route" : "company",
  );
  const [exportErr, setExportErr] = useState<string | null>(null);
  const { busy: exporting, run: runExport } = useAsyncAction();

  const rangeErr = !from || !to ? "Chọn đủ từ ngày và đến ngày." : from > to ? "Từ ngày phải trước hoặc trùng đến ngày." : null;
  const load = useCallback(
    () =>
      rangeErr ? Promise.resolve(null) : api.getReport(kind, { from, to, group_by: groupBy }),
    [api, kind, from, to, groupBy, rangeErr],
  );
  const state = useResource(load);

  const scope = mode === "company" ? (adminMe?.company?.name ?? "Đơn vị của bạn") : "Toàn hệ thống";
  const heading = rangeErr
    ? { title: "Báo cáo", subtitle: scope }
    : reportHeading(from, to, today, scope);

  const handleExport = () =>
    runExport(async () => {
      setExportErr(null);
      try {
        const blob = await api.downloadReport(kind, { from, to, group_by: groupBy });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `ticketbus-${kind}-${from}-${to}.xlsx`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch (err) {
        setExportErr(errorText(err, "Không thể xuất file Excel."));
      }
    });

  const totalLabel = mode === "company" ? "Tổng" : "Toàn hệ thống";

  function labelColumn<T extends { label: string; total?: boolean }>(width: number): Column<T> {
    return {
      key: "label",
      header: groupBy === "route" ? "Tuyến" : "Đơn vị",
      width,
      render: (r) =>
        groupBy === "route" && !r.total && r.label !== "Không rõ" ? (
          <RoutePlate routeRef={routeRefOf(r.label)} />
        ) : (
          <strong>{r.label}</strong>
        ),
    };
  }

  function view<K extends VisibleReportKind>(
    stats: Stat[],
    cols: Column<Row<K>>[],
    rows: Row<K>[],
    caption: string,
    empty: string,
    className = "",
  ) {
    return (
      <>
        <StatPanel stats={stats} className={className} />
        {rows.length <= 1 ? (
          <StateView kind="empty" title={empty} />
        ) : (
          <DataTable
            className="tb-table--r58"
            columns={cols}
            rows={rows}
            rowClassName={(r) => (r.total ? "tb-row--total" : "")}
            caption={caption}
          />
        )}
      </>
    );
  }

  function withTotal<K extends VisibleReportKind>(): Row<K>[] {
    const rep = state.data!;
    return [
      ...rep.rows.map((r) => ({ ...(r as unknown as ReportRows[K]), id: r.key, label: r.label })),
      { ...(rep.totals as ReportRows[K]), id: "total", label: totalLabel, total: true },
    ];
  }

  const renderReport = () => {
    if (rangeErr) return <AlertBanner tone="error">{rangeErr}</AlertBanner>;
    if (state.loading) return <StateView kind="loading" />;
    if (state.error) return <LoadError error={state.error} onRetry={() => void state.reload()} />;
    const rep = state.data;
    if (!rep) return <StateView kind="empty" />;

    if (rep.kind === "revenue") {
      const t = rep.totals as ReportRows["revenue"];
      const rides = t.paid_rides + t.free_rides;
      return view<"revenue">(
        [
          { label: "Doanh thu", value: formatBigMoney(t.revenue), accent: true, main: true },
          { label: "Lượt khách", value: formatNumber(rides), sub: "Căn cứ tính trợ giá" },
          { label: "Chuyến đã chạy", value: formatNumber(t.trips) },
          {
            label: "Lượt miễn vé",
            value: rides ? `${Math.round((t.free_rides / rides) * 100)}%` : "—",
            sub: `${formatNumber(t.free_rides)} lượt`,
          },
        ],
        [
          labelColumn(260),
          { key: "paid", header: "Lượt trả tiền", width: 150, align: "right", render: (r) => fig(formatNumber(r.paid_rides)) },
          { key: "free", header: "Lượt miễn vé", width: 150, align: "right", render: (r) => fig(formatNumber(r.free_rides)) },
          { key: "rev", header: "Doanh thu", width: 214, align: "right", render: (r) => fig(formatMoney(r.revenue)) },
          { key: "trips", header: "Chuyến đã chạy", width: 176, align: "right", render: (r) => fig(formatNumber(r.trips)) },
          { key: "off", header: "Lượt mất mạng", width: 170, align: "right", render: (r) => fig(formatPercent(r.offline_ratio)) },
        ],
        withTotal<"revenue">(),
        "Báo cáo doanh thu",
        "Chưa có dữ liệu trong khoảng ngày này.",
        "tb-stats--revenue",
      );
    }

    if (rep.kind === "debt") {
      const t = rep.totals as ReportRows["debt"];
      return view<"debt">(
        [
          { label: "Nợ phát sinh", value: formatMoney(t.incurred) },
          { label: "Đã thu lại", value: formatMoney(t.collected) },
          { label: "Còn nợ", value: formatMoney(t.outstanding), accent: true },
        ],
        [
          labelColumn(260),
          { key: "inc", header: "Phát sinh", width: 162, align: "right", render: (r) => fig(formatMoney(r.incurred)) },
          { key: "col", header: "Đã thu", width: 162, align: "right", render: (r) => fig(formatMoney(r.collected)) },
          { key: "out", header: "Còn nợ", width: 162, align: "right", render: (r) => fig(formatMoney(r.outstanding)) },
          { key: "acc", header: "Tài khoản", width: 128, align: "right", render: (r) => fig(formatNumber(r.accounts)) },
          { key: "ratio", header: "Tỷ lệ thu", width: 246, render: (r) => <CollectRate incurred={r.incurred} collected={r.collected} /> },
        ],
        withTotal<"debt">(),
        "Báo cáo nợ và thất thu",
        "Chưa có dữ liệu nợ trong khoảng ngày này.",
      );
    }

    const t = rep.totals as ReportRows["reconciliation"];
    return view<"reconciliation">(
      [
        { label: "Ca đã nhận tiền", value: formatNumber(t.closed_shifts) },
        { label: "Phải nộp", value: formatMoney(t.expected_cash) },
        { label: "Lệch", value: formatSignedMoney(t.difference), accent: true },
        { label: "Ca lệch", value: formatNumber(t.discrepancy_shifts), accent: true },
      ],
      [
        labelColumn(260),
        { key: "closed", header: "Ca đã nhận tiền", width: 178, align: "right", render: (r) => fig(formatNumber(r.closed_shifts)) },
        { key: "exp", header: "Phải nộp", width: 196, align: "right", render: (r) => fig(formatMoney(r.expected_cash)) },
        { key: "rec", header: "Thực nhận", width: 196, align: "right", render: (r) => fig(formatMoney(r.received_cash)) },
        { key: "diff", header: "Lệch", width: 162, align: "right", render: (r) => fig(formatSignedMoney(r.difference)) },
        { key: "disc", header: "Ca lệch", width: 128, align: "right", render: (r) => fig(formatNumber(r.discrepancy_shifts)) },
      ],
      withTotal<"reconciliation">(),
      "Báo cáo đối soát tiền",
      "Chưa có ca đã nhận tiền trong khoảng ngày này.",
    );
  };

  return (
    <section className="tb-page" aria-labelledby="reports-title">
      <PageHeader id="reports-title" title={heading.title} subtitle={heading.subtitle}>
        <Button
          variant="secondary"
          className="tb-btn--w150"
          disabled={exporting || !!rangeErr}
          onClick={() => void handleExport()}
        >
          {exporting ? "Đang xuất..." : "Xuất Excel"}
        </Button>
      </PageHeader>

      {exportErr ? <AlertBanner tone="error">{exportErr}</AlertBanner> : null}

      <div className="tb-filter-row">
        <Tabs label="Loại báo cáo" items={TABS} value={kind} onChange={setKind} />
        <div className="tb-date-filters">
          <label className="tb-inline-label">
            Từ ngày
            <input type="date" className="tb-input tb-input--compact" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="tb-inline-label">
            Đến ngày
            <input type="date" className="tb-input tb-input--compact" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
          {mode !== "company" ? (
            <label className="tb-inline-label">
              Nhóm theo
              <select
                className="tb-input tb-input--compact"
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as "company" | "route")}
              >
                <option value="company">Đơn vị</option>
                <option value="route">Tuyến</option>
              </select>
            </label>
          ) : null}
        </div>
      </div>

      {renderReport()}
    </section>
  );
}

function CollectRate({ incurred, collected }: { incurred: number; collected: number }) {
  if (incurred <= 0) return <span className="tb-muted">—</span>;
  const percent = Math.round((collected / incurred) * 100);
  return (
    <div className="tb-rate">
      <span className="tb-rate-track" aria-hidden="true">
        <span style={{ width: `${Math.min(100, percent)}%` }} />
      </span>
      <span className="tb-fig tb-fig--sm">{percent}%</span>
    </div>
  );
}
