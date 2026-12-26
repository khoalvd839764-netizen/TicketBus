import React, { useCallback } from "react";
import type { Dashboard } from "@ticketbus/api-client";
import {
  DataTable,
  LoadError,
  PageHeader,
  RoutePlate,
  StatPanel,
  StateView,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import {
  formatMoney,
  formatNumber,
  formatPercent,
  formatWeekdayDate,
  weekdayName,
} from "../features/format";
import { useResource } from "../features/list/useResource";
import { fillHours, routeRefOf } from "../features/views";

export interface DashboardPageProps {
  mode: "admin" | "center" | "company";
}

type BreakdownRow = Dashboard["breakdown"][number] & { id: string };

const num = (value: number) => <span className="tb-fig">{formatNumber(value)}</span>;
const money = (value: number) => <span className="tb-fig">{formatMoney(value)}</span>;

export function DashboardPage({ mode }: DashboardPageProps) {
  const { api, adminMe } = useAuth();
  const load = useCallback(() => api.getDashboard(), [api]);
  const state = useResource(load);

  if (state.loading) return <StateView kind="loading" />;
  if (state.error) return <LoadError error={state.error} onRetry={() => void state.reload()} />;
  const data = state.data;
  if (!data) return <StateView kind="empty" />;

  const rows: BreakdownRow[] = data.breakdown.map((b) => ({ ...b, id: b.key }));
  if (mode === "admin") return <AdminDashboard data={data} rows={rows} />;

  const center = mode === "center";
  const cols: Column<BreakdownRow>[] = center
    ? [
        { key: "label", header: "Đơn vị", width: 376, render: (r) => <strong>{r.label}</strong> },
        {
          key: "open",
          header: "Ca đang chạy",
          width: 248,
          align: "right",
          render: (r) => num(r.open_shifts),
        },
        {
          key: "rides",
          header: "Lượt khách",
          width: 248,
          align: "right",
          render: (r) => num(r.rides),
        },
        {
          key: "off",
          header: "Lượt mất mạng",
          width: 248,
          align: "right",
          render: (r) => <span className="tb-fig">{formatPercent(r.offline_ratio)}</span>,
        },
      ]
    : [
        {
          key: "label",
          header: "Tuyến",
          width: 480,
          render: (r) => <RoutePlate routeRef={routeRefOf(r.label)} />,
        },
        {
          key: "rides",
          header: "Lượt khách",
          width: 320,
          align: "right",
          render: (r) => num(r.rides),
        },
        {
          key: "revenue",
          header: "Doanh thu",
          width: 320,
          align: "right",
          render: (r) => money(r.revenue),
        },
      ];

  return (
    <section className="tb-page" aria-labelledby="dash-title">
      <PageHeader
        id="dash-title"
        title="Tổng quan"
        subtitle={`${formatWeekdayDate(data.date)}. ${center ? "Toàn hệ thống" : (adminMe?.company?.name ?? "Đơn vị của bạn")}`}
      />
      <StatPanel
        className="tb-stats--dash"
        stats={
          center
            ? [
                ...(data.open_review_flags === null
                  ? []
                  : [
                      {
                        label: "Lượt nghi vấn",
                        value: formatNumber(data.open_review_flags),
                        accent: true,
                      },
                    ]),
                ...(data.debt
                  ? [{ label: "Tài khoản đang nợ", value: formatNumber(data.debt.accounts) }]
                  : []),
                { label: "Lượt khách", value: formatNumber(data.rides) },
              ]
            : [
                {
                  label: "Ca lệch tiền",
                  value: formatNumber(data.discrepancy_shifts),
                  accent: true,
                },
                { label: "Ca đang chạy", value: formatNumber(data.open_shifts) },
                { label: "Doanh thu", value: formatMoney(data.revenue) },
              ]
        }
      />
      {center ? <h2 className="tb-block-title">Các đơn vị vận tải hôm nay</h2> : null}
      {rows.length === 0 ? (
        <StateView kind="empty" title="Chưa có dữ liệu trong ngày." />
      ) : (
        <DataTable
          className={center ? "tb-table--units" : "tb-table--r58"}
          columns={cols}
          rows={rows}
          caption={center ? "Các đơn vị vận tải hôm nay" : "Thống kê theo tuyến"}
        />
      )}
    </section>
  );
}

/** AA1: tấm doanh thu lớn, biểu đồ theo giờ, bảng đơn vị. */
function AdminDashboard({ data, rows }: { data: Dashboard; rows: BreakdownRow[] }) {
  const prev = data.revenue_prev_week;
  const diff = prev && prev > 0 ? Math.round(((data.revenue - prev) / prev) * 100) : null;
  const hours = fillHours(data.rides_by_hour);
  const max = Math.max(1, ...hours.map((h) => h.rides));
  const peak = hours.findIndex((h) => h.rides === max);
  const weekday = weekdayName(data.date);

  const cols: Column<BreakdownRow>[] = [
    { key: "label", header: "Đơn vị", width: 180, render: (r) => <strong>{r.label}</strong> },
    { key: "rides", header: "Lượt", width: 92, align: "right", render: (r) => num(r.rides) },
    {
      key: "revenue",
      header: "Doanh thu",
      width: 160,
      align: "right",
      render: (r) => money(r.revenue),
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="dash-title">
      <div className="tb-glass tb-hero">
        <img src="/assets/trong-dong-chim-xanh.png" alt="" />
        <h1 id="dash-title" className="tb-hero-title">
          Tổng quan
        </h1>
        <p className="tb-hero-date">{formatWeekdayDate(data.date)}</p>
        <div className="tb-hero-label">Doanh thu hôm nay</div>
        <div className="tb-hero-main">
          <span className="tb-hero-amount">{formatMoney(data.revenue)}</span>
          {diff !== null ? (
            <span className="tb-hero-compare">
              {diff >= 0 ? "Tăng" : "Giảm"} {Math.abs(diff)}% so với {weekday} trước
            </span>
          ) : null}
        </div>
        <div className="tb-hero-kpis">
          <div>
            <div className="tb-kpi-label">Lượt khách</div>
            <div className="tb-kpi-value">{formatNumber(data.rides)}</div>
            <div className="tb-kpi-sub">Gồm {formatNumber(data.free_rides)} lượt miễn vé</div>
          </div>
          <div>
            <div className="tb-kpi-label">Lượt lúc mất mạng</div>
            <div className="tb-kpi-value">{formatPercent(data.offline_ratio)}</div>
            {data.top_offline_route ? (
              <div className="tb-kpi-sub">Cao nhất: tuyến {data.top_offline_route.ref}</div>
            ) : null}
          </div>
          {data.debt ? (
            <div>
              <div className="tb-kpi-label">Nợ chưa thu</div>
              <div className="tb-kpi-value">{formatMoney(data.debt.total)}</div>
              <div className="tb-kpi-sub">{formatNumber(data.debt.accounts)} tài khoản</div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="tb-dash-grid">
        <div>
          <h2 className="tb-block-title">Lượt khách theo giờ</h2>
          {hours.length === 0 ? (
            <p className="tb-muted">Chưa có lượt khách nào trong ngày.</p>
          ) : (
            <ul className="tb-bar-chart" aria-label="Lượt khách theo giờ">
              {hours.map((h, i) => (
                <li
                  key={h.hour}
                  className={`tb-bar-col ${i === peak ? "tb-bar-col--peak" : ""}`}
                  title={`${h.hour}h: ${formatNumber(h.rides)} lượt`}
                >
                  <span className={i === peak ? "tb-bar-val" : "tb-sr-only"}>
                    {formatNumber(h.rides)}
                  </span>
                  <span
                    className="tb-bar"
                    style={{ height: h.rides ? Math.max(8, (h.rides / max) * 370) : 0 }}
                  />
                  <span className="tb-bar-label">{h.hour}h</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h2 className="tb-block-title">Theo đơn vị vận tải</h2>
          {rows.length === 0 ? (
            <StateView kind="empty" title="Chưa có dữ liệu trong ngày." />
          ) : (
            <DataTable
              className="tb-table--mini"
              base={432}
              columns={cols}
              rows={rows}
              caption="Thống kê theo đơn vị vận tải"
            />
          )}
        </div>
      </div>
    </section>
  );
}
