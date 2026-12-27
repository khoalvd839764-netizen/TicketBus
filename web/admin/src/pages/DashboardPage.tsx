import React, { useCallback, useState } from "react";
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
        <HourlyRidesChart hours={hours} />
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

/** Biểu đồ cột tương tác: rê chuột, bấm hoặc dùng phím mũi tên để xem từng khung giờ. */
function HourlyRidesChart({ hours }: { hours: ReturnType<typeof fillHours> }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  if (hours.length === 0) {
    return (
      <div>
        <h2 className="tb-block-title">Lượt khách theo giờ</h2>
        <p className="tb-muted">Chưa có lượt khách nào trong ngày.</p>
      </div>
    );
  }

  const max = Math.max(1, ...hours.map((h) => h.rides));
  const peakIdx = hours.findIndex((h) => h.rides === max);
  const total = hours.reduce((sum, h) => sum + h.rides, 0);
  const avg = Math.round(total / hours.length);
  const activeIdx = hoveredIdx ?? selectedIdx ?? peakIdx;
  const active = hours[activeIdx] ?? hours[peakIdx];
  const prev = activeIdx > 0 ? hours[activeIdx - 1] : null;
  const share = total > 0 ? active.rides / total : 0;
  const delta =
    prev && prev.rides > 0 ? Math.round(((active.rides - prev.rides) / prev.rides) * 100) : null;
  const hourRange = `${String(active.hour).padStart(2, "0")}:00 – ${String(active.hour).padStart(2, "0")}:59`;
  const maxBarH = 230;
  const avgBottom = Math.round(30 + (avg / max) * maxBarH);

  function moveFocus(idx: number, dir: -1 | 1) {
    const next = Math.max(0, Math.min(hours.length - 1, idx + dir));
    setSelectedIdx(next);
    setHoveredIdx(null);
  }

  return (
    <div className="tb-hourly-panel">
      <div className="tb-hourly-head">
        <div>
          <h2 className="tb-block-title tb-hourly-title">Lượt khách theo giờ</h2>
          <p className="tb-hourly-meta">
            Trung bình <span className="tb-fig">{formatNumber(avg)}</span> lượt/giờ
            {selectedIdx !== null ? " · Bấm lại cột để bỏ ghim" : null}
          </p>
        </div>
        <div className="tb-hourly-readout" aria-live="polite">
          <div className="tb-hourly-readout-left">
            <div className="tb-hourly-readout-top">
              <span className="tb-hourly-range">{hourRange}</span>
              {activeIdx === peakIdx ? <span className="tb-hourly-tag">Cao điểm</span> : null}
            </div>
            <div className="tb-hourly-readout-sub">
              {formatPercent(share)} trong ngày
              {delta !== null
                ? ` · ${delta >= 0 ? "+" : "−"}${Math.abs(delta)}% so với ${prev!.hour}h`
                : ""}
            </div>
          </div>
          <div className="tb-hourly-readout-val">
            <span className="tb-fig">{formatNumber(active.rides)}</span> lượt
          </div>
        </div>
      </div>

      <div
        className={`tb-bar-wrap${hoveredIdx !== null || selectedIdx !== null ? " tb-bar-wrap--active" : ""}`}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <div
          className="tb-bar-avg"
          style={{ bottom: `${avgBottom}px` }}
          aria-hidden="true"
        >
          <span>TB {formatNumber(avg)}</span>
        </div>
        <ul className="tb-bar-chart" aria-label="Lượt khách theo giờ">
          {hours.map((h, i) => {
            const isPeak = i === peakIdx;
            const isSelected = i === selectedIdx;
            const isActive = i === activeIdx;
            const barHeight = h.rides ? Math.max(8, (h.rides / max) * maxBarH) : 0;
            return (
              <li
                key={h.hour}
                className={[
                  "tb-bar-col",
                  isPeak ? "tb-bar-col--peak" : "",
                  isActive ? "tb-bar-col--active" : "",
                  isSelected ? "tb-bar-col--selected" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <button
                  type="button"
                  className="tb-bar-btn"
                  aria-label={`${h.hour}h: ${formatNumber(h.rides)} lượt`}
                  aria-pressed={isSelected}
                  onMouseEnter={() => setHoveredIdx(i)}
                  onFocus={() => setHoveredIdx(i)}
                  onBlur={() => setHoveredIdx((cur) => (cur === i ? null : cur))}
                  onClick={() => setSelectedIdx((cur) => (cur === i ? null : i))}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft") {
                      e.preventDefault();
                      moveFocus(i, -1);
                    } else if (e.key === "ArrowRight") {
                      e.preventDefault();
                      moveFocus(i, 1);
                    } else if (e.key === "Escape") {
                      setSelectedIdx(null);
                      setHoveredIdx(null);
                    }
                  }}
                >
                  <span className={isActive ? "tb-bar-val" : "tb-sr-only"}>
                    {formatNumber(h.rides)}
                  </span>
                  <span className="tb-bar" style={{ height: barHeight }} />
                  <span className="tb-bar-label">{h.hour}h</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
