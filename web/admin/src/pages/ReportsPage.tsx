import React, { useCallback, useState } from "react";
import type {
  CounterCollectionsReport,
  OfflineSyncReport,
  ReportKind,
  ReportRows,
  ScheduleAdherenceReport,
} from "@ticketbus/api-client";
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
import {
  buildReportSearch,
  parseReportQuery,
  type ReportTab,
} from "../features/adminDashboard";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { downloadBlob } from "../features/csv";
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
  search?: string;
  onNavigate?: (path: string, replace?: boolean) => void;
}

type VisibleReportKind = Exclude<ReportKind, "offline">;
type ExtendedReportTab = ReportTab;
type Row<K extends VisibleReportKind> = ReportRows[K] & {
  id: string;
  label: string;
  route_name?: string | null;
  total?: boolean;
};

const TABS: Array<{ value: ExtendedReportTab; label: string }> = [
  { value: "revenue", label: "Doanh thu, lượt" },
  { value: "debt", label: "Nợ, thất thu" },
  { value: "reconciliation", label: "Đối soát tiền" },
  { value: "adherence", label: "Đúng lịch" },
  { value: "offline_sync", label: "Mất mạng" },
  { value: "counter_collections", label: "Thu hộ tại quầy" },
];

const REPORT_BASE: Record<ReportsPageProps["mode"], string> = {
  admin: "/admin/reports",
  center: "/center/reports",
  company: "/company/reports",
};

const fig = (text: string) => <span className="tb-fig">{text}</span>;

export function ReportsPage({ mode, search = "", onNavigate }: ReportsPageProps) {
  const { api, adminMe } = useAuth();
  const parsed = parseReportQuery(search, mode);
  const kind = parsed.tab;
  const groupBy = parsed.group;
  const today = todayIsoLocal();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [exportErr, setExportErr] = useState<string | null>(null);
  const { busy: exporting, run: runExport } = useAsyncAction();

  const updateQuery = (nextTab: ExtendedReportTab, nextGroup: "company" | "route") => {
    setExportErr(null);
    onNavigate?.(`${REPORT_BASE[mode]}${buildReportSearch(nextTab, nextGroup, mode)}`, true);
  };

  const isStandardReport = kind === "revenue" || kind === "debt" || kind === "reconciliation";
  const rangeErr = !from || !to ? "Chọn đủ từ ngày và đến ngày." : from > to ? "Từ ngày phải trước hoặc trùng đến ngày." : null;
  const load = useCallback(
    () =>
      rangeErr || !isStandardReport
        ? Promise.resolve(null)
        : api.getReport(kind, { from, to, group_by: groupBy }),
    [api, kind, from, to, groupBy, rangeErr, isStandardReport],
  );
  const state = useResource(load);
  const adhRes = useResource<ScheduleAdherenceReport | null>(
    useCallback(
      () => (rangeErr || kind !== "adherence" ? Promise.resolve(null) : api.getScheduleAdherenceReport({ from_date: from, to_date: to })),
      [api, kind, from, to, rangeErr],
    ),
  );
  const offRes = useResource<OfflineSyncReport | null>(
    useCallback(
      () => (rangeErr || kind !== "offline_sync" ? Promise.resolve(null) : api.getOfflineSyncReport({ from_date: from, to_date: to })),
      [api, kind, from, to, rangeErr],
    ),
  );
  const ccRes = useResource<CounterCollectionsReport | null>(
    useCallback(
      () =>
        rangeErr || kind !== "counter_collections"
          ? Promise.resolve(null)
          : api.getCounterCollectionsReport({ from_date: from, to_date: to }),
      [api, kind, from, to, rangeErr],
    ),
  );

  const scope = mode === "company" ? (adminMe?.company?.name ?? "Đơn vị của bạn") : "Toàn hệ thống";
  const heading = rangeErr
    ? { title: "Báo cáo", subtitle: scope }
    : reportHeading(from, to, today, scope);

  const handleExport = () =>
    runExport(async () => {
      setExportErr(null);
      try {
        if (kind === "adherence") {
          const blob = await api.downloadScheduleAdherenceReport({ from_date: from, to_date: to });
          downloadBlob(blob, `ticketbus-schedule-adherence-${from}-${to}.xlsx`);
          return;
        }
        if (kind === "offline_sync") {
          const blob = await api.downloadOfflineSyncReport({ from_date: from, to_date: to });
          downloadBlob(blob, `ticketbus-offline-sync-${from}-${to}.xlsx`);
          return;
        }
        if (kind === "counter_collections") {
          const blob = await api.downloadCounterCollectionsReport({ from_date: from, to_date: to });
          downloadBlob(blob, `ticketbus-counter-collections-${from}-${to}.xlsx`);
          return;
        }
        const blob = await api.downloadReport(kind, { from, to, group_by: groupBy });
        downloadBlob(blob, `ticketbus-${kind}-${from}-${to}.xlsx`);
      } catch (err) {
        setExportErr(errorText(err, "Không thể xuất file báo cáo."));
      }
    });

  const totalLabel = mode === "company" ? "Tổng" : "Toàn hệ thống";

  function labelColumn<T extends { label: string; route_name?: string | null; total?: boolean }>(width: number): Column<T> {
    return {
      key: "label",
      header: groupBy === "route" ? "Tuyến" : "Đơn vị",
      width,
      render: (r) =>
        groupBy === "route" && !r.total && r.label !== "Không rõ" ? (
          <span className="tb-route-cell">
            <RoutePlate routeRef={routeRefOf(r.label)} />
            {r.route_name ? <span className="tb-route-full-name">{r.route_name}</span> : null}
          </span>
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
      ...rep.rows.map((r) => ({
        ...(r as unknown as ReportRows[K]),
        id: r.key,
        label: r.label,
        route_name: r.route_name,
      })),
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
        <div className="tb-tabs-scroll">
          <Tabs
            label="Loại báo cáo"
            items={TABS}
            value={kind}
            onChange={(next) => updateQuery(next, groupBy)}
          />
        </div>
        <div className="tb-date-filters">
          <label className="tb-inline-label">
            Từ ngày
            <input type="date" className="tb-input tb-input--compact" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="tb-inline-label">
            Đến ngày
            <input type="date" className="tb-input tb-input--compact" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
          {mode !== "company" && isStandardReport ? (
            <label className="tb-inline-label">
              Nhóm theo
              <select
                className="tb-input tb-input--compact"
                value={groupBy}
                onChange={(e) => updateQuery(kind, e.target.value as "company" | "route")}
              >
                <option value="company">Đơn vị</option>
                <option value="route">Tuyến</option>
              </select>
            </label>
          ) : null}
        </div>
      </div>

      {kind === "adherence" ? (
        adhRes.loading && !adhRes.data ? (
          <StateView kind="loading" />
        ) : adhRes.error ? (
          <StateView kind="error" message={errorText(adhRes.error, "Không tải được báo cáo đúng lịch.")} />
        ) : adhRes.data ? (
          <div>
            <StatPanel
              stats={[
                { label: "Tỷ lệ thực hiện", value: adhRes.data.total_planned > 0 ? `${adhRes.data.adherence_pct}%` : "—" },
                { label: "Đúng giờ", value: formatNumber(adhRes.data.on_time) },
                { label: "Trễ", value: formatNumber(adhRes.data.late) },
                { label: "Bỏ chuyến / Ngoài lịch", value: `${adhRes.data.missed} / ${adhRes.data.unscheduled}` },
              ]}
            />
            {adhRes.data.by_route.length === 0 ? (
              <StateView kind="empty" title="Chưa có dữ liệu lịch chạy trong khoảng ngày này." />
            ) : (
              <table className="tb-table" style={{ marginTop: 16 }}>
                <thead>
                  <tr>
                    <th>Tuyến</th>
                    <th>Kế hoạch</th>
                    <th>Đúng giờ</th>
                    <th>Trễ</th>
                    <th>Bỏ chuyến</th>
                    <th>Ngoài lịch</th>
                  </tr>
                </thead>
                <tbody>
                  {adhRes.data.by_route.map((r) => (
                    <tr key={r.route_id}>
                      <td>
                        <RoutePlate routeRef={r.ref} /> {r.name}
                      </td>
                      <td className="tb-num">{r.planned}</td>
                      <td className="tb-num">{r.on_time}</td>
                      <td className="tb-num">{r.late}</td>
                      <td className="tb-num">{r.missed}</td>
                      <td className="tb-num">{r.unscheduled}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : null
      ) : kind === "offline_sync" ? (
        offRes.loading && !offRes.data ? (
          <StateView kind="loading" />
        ) : offRes.error ? (
          <StateView kind="error" message={errorText(offRes.error, "Không tải được báo cáo mất mạng.")} />
        ) : offRes.data ? (
          <div>
            <StatPanel
              stats={[
                { label: "Tổng lượt", value: formatNumber(offRes.data.total_scans) },
                { label: "Lượt mất mạng", value: formatNumber(offRes.data.offline_scans) },
                { label: "Tỷ lệ mất mạng", value: `${offRes.data.offline_pct}%` },
              ]}
            />
            {offRes.data.by_device.length === 0 ? (
              <StateView kind="empty" title="Chưa có dữ liệu đồng bộ trong khoảng ngày này." />
            ) : (
              <table className="tb-table" style={{ marginTop: 16 }}>
                <thead>
                  <tr>
                    <th>Thiết bị POS</th>
                    <th>Tổng lượt</th>
                    <th>Lượt mất mạng</th>
                    <th>Trễ đồng bộ TB (giây)</th>
                  </tr>
                </thead>
                <tbody>
                  {offRes.data.by_device.map((d) => (
                    <tr key={d.device_id}>
                      <td>{d.device_name}</td>
                      <td className="tb-num">{d.total_scans}</td>
                      <td className="tb-num">{d.offline_scans}</td>
                      <td className="tb-num">{d.avg_delay_s}s</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : null
      ) : kind === "counter_collections" ? (
        rangeErr ? (
          <AlertBanner tone="error">{rangeErr}</AlertBanner>
        ) : ccRes.loading && !ccRes.data ? (
          <StateView kind="loading" />
        ) : ccRes.error ? (
          <LoadError error={ccRes.error} onRetry={() => void ccRes.reload()} />
        ) : ccRes.data ? (
          <CounterCollectionsView report={ccRes.data} totalLabel={totalLabel} />
        ) : null
      ) : (
        renderReport()
      )}
    </section>
  );
}

function CounterCollectionsView({
  report,
  totalLabel,
}: {
  report: CounterCollectionsReport;
  totalLabel: string;
}) {
  const cashTopup = report.items.reduce((s, r) => s + r.cash_topup, 0);
  const cardDeposit = report.items.reduce((s, r) => s + r.card_deposit, 0);
  const cardRefund = report.items.reduce((s, r) => s + r.card_refund, 0);
  const netCollected = report.items.reduce((s, r) => s + r.net_collected, 0);

  type CounterRow = CounterCollectionsReport["items"][number] & { id: string; total?: boolean };
  const rows: CounterRow[] = [
    ...report.items.map((r) => ({ ...r, id: r.company_id })),
    {
      id: "total",
      company_id: "total",
      company_name: totalLabel,
      cash_topup: cashTopup,
      card_deposit: cardDeposit,
      card_refund: cardRefund,
      net_collected: netCollected,
      total: true,
    },
  ];

  const cols: Column<CounterRow>[] = [
    {
      key: "company",
      header: "Đơn vị vận tải",
      width: 300,
      render: (r) => <strong>{r.company_name}</strong>,
    },
    { key: "topup", header: "Nạp tiền mặt", width: 170, align: "right", render: (r) => fig(formatMoney(r.cash_topup)) },
    { key: "deposit", header: "Cọc thẻ", width: 160, align: "right", render: (r) => fig(formatMoney(r.card_deposit)) },
    { key: "refund", header: "Hoàn cọc / trả thẻ", width: 180, align: "right", render: (r) => fig(formatMoney(r.card_refund)) },
    { key: "net", header: "Thực thu ròng", width: 180, align: "right", render: (r) => fig(formatMoney(r.net_collected)) },
  ];

  return (
    <>
      <StatPanel
        stats={[
          { label: "Thực thu ròng", value: formatBigMoney(netCollected), accent: true, main: true },
          { label: "Nạp tiền mặt", value: formatMoney(cashTopup) },
          { label: "Cọc thẻ", value: formatMoney(cardDeposit) },
          { label: "Hoàn cọc / trả thẻ", value: formatMoney(cardRefund) },
        ]}
      />
      {report.items.length === 0 ? (
        <StateView kind="empty" title="Chưa có giao dịch thu hộ tại quầy trong khoảng ngày này." />
      ) : (
        <DataTable
          className="tb-table--r58"
          columns={cols}
          rows={rows}
          rowClassName={(r) => (r.total ? "tb-row--total" : "")}
          caption="Báo cáo thu hộ tại quầy"
        />
      )}
    </>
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
