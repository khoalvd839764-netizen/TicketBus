import React, { useCallback, useState } from "react";
import type {
  CenterAttentionItem,
  CompanySummaryBe10,
  Dashboard,
  ScheduleAdherenceReport,
} from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  DataTable,
  LoadError,
  RoutePlate,
  StateView,
  type Column,
} from "../components";
import { useAttention } from "../features/attention/AttentionContext";
import { useAuth } from "../features/auth/AuthContext";
import { centerScopes } from "../features/auth/roles";
import {
  formatClock,
  formatMoney,
  formatNumber,
  formatWeekdayDate,
  todayIsoLocal,
} from "../features/format";
import { useResource } from "../features/list/useResource";

const MAX_PREVIEW = 8;

type NetworkRow = ScheduleAdherenceReport["by_route"][number] & { id: string };
type CompanyRow = {
  id: string;
  name: string;
  open_shifts: number;
  rides: number;
  status: string;
  active_routes_count: number;
};

function AttentionListBlock({
  title,
  items,
  loading,
  error,
  onRetry,
  onNavigate,
}: {
  title: string;
  items: CenterAttentionItem[];
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  onNavigate?: (path: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? items : items.slice(0, MAX_PREVIEW);
  const hiddenCount = Math.max(0, items.length - MAX_PREVIEW);

  return (
    <section className="tb-card tb-dv-section" aria-label={title}>
      <div className="tb-dv-section-head">
        <h2 className="tb-dv-section-title">{title}</h2>
        {items.length > 0 ? <Badge tone="cho">{items.length} việc</Badge> : null}
      </div>
      {error ? (
        <AlertBanner tone="error">
          Không tải được danh sách việc cần xử lý.{" "}
          <button type="button" className="tb-link-btn" onClick={onRetry}>
            Thử lại
          </button>
        </AlertBanner>
      ) : loading && items.length === 0 ? (
        <p className="tb-muted">Đang kiểm tra các việc đang chờ...</p>
      ) : items.length === 0 ? (
        <p className="tb-muted" style={{ margin: 0 }}>
          Không có việc nào đang chờ.
        </p>
      ) : (
        <>
          <ul className="tb-dv-att-list">
            {visible.map((item) => (
              <li
                key={item.id}
                className={`tb-dv-att-row${item.urgent ? " tb-dv-att-row--urgent" : ""}`}
              >
                <span className="tb-dv-att-time">
                  {item.urgent ? (
                    <Badge tone="xau">{item.time_label}</Badge>
                  ) : (
                    <span className="tb-num tb-muted">{item.time_label}</span>
                  )}
                </span>
                <span className="tb-dv-att-title">{item.title}</span>
                <span className="tb-dv-att-act">
                  <Button
                    size="table"
                    variant="secondary"
                    onClick={() => onNavigate?.(item.action_path)}
                  >
                    {item.action_label}
                  </Button>
                </span>
              </li>
            ))}
          </ul>
          {hiddenCount > 0 ? (
            <div style={{ marginTop: 10 }}>
              <button
                type="button"
                className="tb-link-btn"
                onClick={() => setShowAll((v) => !v)}
              >
                {showAll ? "Thu gọn" : `Xem thêm (${hiddenCount} việc)`}
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

export function CenterDashboard({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const { api, adminMe } = useAuth();
  const { centerData, centerError, centerLoading, reloadCenter } = useAttention();
  const scopes = centerScopes(adminMe?.session.roles ?? []);
  const hasOps = scopes.includes("CENTER_OPS");
  const hasCare = scopes.includes("CENTER_CARE");
  const hasBoth = hasOps && hasCare;
  const today = todayIsoLocal();

  // API chung cho cả hai phạm vi (server tự trả null phần của phạm vi kia)
  const dashRes = useResource<Dashboard>(useCallback(() => api.getDashboard(), [api]));

  // API chỉ thuộc Khai thác — tuyệt đối KHÔNG gọi khi chỉ giữ Vé và khách hàng
  const adherenceRes = useResource<ScheduleAdherenceReport | null>(
    useCallback(
      () =>
        hasOps
          ? api.getScheduleAdherenceReport({ from_date: today, to_date: today })
          : Promise.resolve(null),
      [api, hasOps, today],
    ),
  );
  const companiesRes = useResource<{ items: CompanySummaryBe10[] } | null>(
    useCallback(
      () => (hasOps ? api.listCompaniesBe10() : Promise.resolve(null)),
      [api, hasOps],
    ),
  );

  const reloadAll = async () => {
    const jobs: Array<Promise<unknown>> = [dashRes.reload(), reloadCenter()];
    if (hasOps) {
      jobs.push(adherenceRes.reload(), companiesRes.reload());
    }
    await Promise.all(jobs);
  };

  const dash = dashRes.data;
  const updatedAt = centerData?.as_of ?? dash?.as_of ?? null;
  const heading = hasBoth
    ? `Quản lý Trung tâm, ${formatWeekdayDate(dash?.date ?? today)}`
    : hasCare
      ? `Việc chờ, ${formatWeekdayDate(dash?.date ?? today)}`
      : `Hôm nay, ${formatWeekdayDate(dash?.date ?? today)}`;

  // Giữ cả hai: SOS chỉ hiện một lần trên cùng, tách ra khỏi hai khối dưới
  const opsRaw = centerData?.ops?.items ?? [];
  const careRaw = centerData?.care?.items ?? [];
  const sharedSos = hasBoth
    ? (careRaw.length ? careRaw : opsRaw).filter((i) => i.kind === "SOS")
    : [];
  const careItems = hasBoth ? careRaw.filter((i) => i.kind !== "SOS") : careRaw;
  const opsItems = hasBoth ? opsRaw.filter((i) => i.kind !== "SOS") : opsRaw;

  const networkRows: NetworkRow[] = (adherenceRes.data?.by_route ?? []).map((r) => ({
    ...r,
    id: r.route_id,
  }));
  const networkCols: Column<NetworkRow>[] = [
    {
      key: "ref",
      header: "Tuyến",
      width: 280,
      render: (r) => (
        <span className="tb-route-cell">
          <RoutePlate routeRef={r.ref} />
          <span className="tb-route-full-name">{r.name}</span>
        </span>
      ),
    },
    { key: "planned", header: "Kế hoạch", width: 100, align: "right", render: (r) => <span className="tb-fig">{formatNumber(r.planned)}</span> },
    { key: "run", header: "Đã chạy", width: 100, align: "right", render: (r) => <span className="tb-fig">{formatNumber(r.on_time + r.late)}</span> },
    { key: "late", header: "Trễ", width: 90, align: "right", render: (r) => <span className="tb-fig">{formatNumber(r.late)}</span> },
    {
      key: "missed",
      header: "Bỏ",
      width: 90,
      align: "right",
      render: (r) =>
        r.missed > 0 ? <Badge tone="xau">{formatNumber(r.missed)}</Badge> : <span className="tb-fig">0</span>,
    },
  ];

  const breakdownByKey = new Map((dash?.breakdown ?? []).map((b) => [b.key, b]));
  const companyRows: CompanyRow[] = (companiesRes.data?.items ?? []).map((c) => {
    const b = breakdownByKey.get(c.id);
    return {
      id: c.id,
      name: c.name,
      open_shifts: b?.open_shifts ?? 0,
      rides: b?.rides ?? 0,
      status: c.status,
      active_routes_count: c.active_routes_count,
    };
  });
  const companyCols: Column<CompanyRow>[] = [
    { key: "name", header: "Đơn vị vận tải", width: 300, render: (r) => <strong>{r.name}</strong> },
    { key: "open", header: "Ca đang chạy", width: 120, align: "right", render: (r) => <span className="tb-fig">{formatNumber(r.open_shifts)}</span> },
    { key: "rides", header: "Lượt", width: 120, align: "right", render: (r) => <span className="tb-fig">{formatNumber(r.rides)}</span> },
    {
      key: "status",
      header: "Trạng thái",
      width: 150,
      render: (r) => (
        <Badge tone={r.status === "ACTIVE" ? "tot" : r.status === "PENDING" ? "cho" : "xau"}>
          {r.status === "ACTIVE" ? "Hoạt động" : r.status === "PENDING" ? "Chờ kích hoạt" : r.status === "SUSPENDED" ? "Tạm ngừng" : "Chấm dứt"}
        </Badge>
      ),
    },
    {
      key: "act",
      header: "",
      width: 110,
      align: "right",
      render: (r) => (
        <Button size="table" variant="secondary" onClick={() => onNavigate?.(`/center/companies/${r.id}`)}>
          Xem đơn vị
        </Button>
      ),
    },
  ];

  const careCounts = centerData?.care?.counts;

  return (
    <section className="tb-page tb-dv-today" aria-labelledby="center-dash-title">
      <header className="tb-dv-topbar">
        <div>
          <h1 id="center-dash-title" className="tb-page-title">
            {heading}
          </h1>
        </div>
        <div className="tb-dv-topbar-right">
          {updatedAt ? <span className="tb-muted">cập nhật {formatClock(updatedAt)}</span> : null}
          <Button
            variant="secondary"
            disabled={dashRes.loading || centerLoading}
            onClick={() => void reloadAll()}
          >
            Tải lại
          </Button>
        </div>
      </header>

      {hasBoth && sharedSos.length > 0 ? (
        <AttentionListBlock
          title="Báo động SOS đang mở"
          items={sharedSos}
          loading={centerLoading}
          error={null}
          onRetry={() => void reloadCenter()}
          onNavigate={onNavigate}
        />
      ) : null}

      {/* Khối Vé và khách hàng (khi giữ cả hai: đặt trước vì có khách đang chờ) */}
      {hasCare ? (
        <div style={{ display: "grid", gap: 20, marginBottom: hasBoth ? 28 : 0 }}>
          {hasBoth ? <h2 className="tb-block-title" style={{ margin: 0 }}>Vé và khách hàng</h2> : null}
          <AttentionListBlock
            title="Đến hạn trước"
            items={careItems}
            loading={centerLoading}
            error={centerError}
            onRetry={() => void reloadCenter()}
            onNavigate={onNavigate}
          />

          <section className="tb-card tb-dv-section" aria-label="Hàng chờ">
            <div className="tb-dv-section-head">
              <h2 className="tb-dv-section-title">Hàng chờ</h2>
            </div>
            {centerLoading && !careCounts ? (
              <p className="tb-muted">Đang tải số lượng hàng chờ...</p>
            ) : centerError && !careCounts ? (
              <AlertBanner tone="error">Không tải được số lượng hàng chờ.</AlertBanner>
            ) : (
              <div className="tb-kpi-strip">
                <button
                  type="button"
                  className="tb-card tb-kpi-mini tb-kpi-btn"
                  onClick={() => onNavigate?.("/center/complaints")}
                >
                  <span className="tb-muted">Khiếu nại</span>
                  <strong className="tb-fig" style={{ fontSize: 22 }}>
                    {formatNumber(careCounts?.complaints ?? 0)}
                  </strong>
                </button>
                <button
                  type="button"
                  className="tb-card tb-kpi-mini tb-kpi-btn"
                  onClick={() => onNavigate?.("/center/concessions")}
                >
                  <span className="tb-muted">Hồ sơ HSSV</span>
                  <strong className="tb-fig" style={{ fontSize: 22 }}>
                    {formatNumber(careCounts?.concessions ?? 0)}
                  </strong>
                </button>
                <button
                  type="button"
                  className="tb-card tb-kpi-mini tb-kpi-btn"
                  onClick={() => onNavigate?.("/center/ekyc")}
                >
                  <span className="tb-muted">Hồ sơ CCCD</span>
                  <strong className="tb-fig" style={{ fontSize: 22 }}>
                    {formatNumber(careCounts?.ekyc ?? 0)}
                  </strong>
                </button>
                <button
                  type="button"
                  className="tb-card tb-kpi-mini tb-kpi-btn"
                  onClick={() => onNavigate?.("/center/review-flags")}
                >
                  <span className="tb-muted">Lượt nghi vấn</span>
                  <strong className="tb-fig" style={{ fontSize: 22 }}>
                    {formatNumber(careCounts?.review_flags ?? dash?.open_review_flags ?? 0)}
                  </strong>
                </button>
              </div>
            )}
          </section>

          <section className="tb-card tb-dv-section" aria-label="Khách đang nợ, thẻ đang chặn">
            <div className="tb-dv-section-head">
              <h2 className="tb-dv-section-title">Khách đang nợ, thẻ đang chặn</h2>
              <Button size="table" variant="secondary" onClick={() => onNavigate?.("/center/blocked")}>
                Mở danh sách
              </Button>
            </div>
            {dashRes.loading && !dash ? (
              <p className="tb-muted">Đang tải số liệu...</p>
            ) : dashRes.error ? (
              <LoadError error={dashRes.error} onRetry={() => void dashRes.reload()} />
            ) : (
              <div className="tb-kpi-strip">
                <div className="tb-card tb-kpi-mini">
                  <span className="tb-muted">Tài khoản đang nợ</span>
                  <strong className="tb-fig" style={{ fontSize: 22 }}>
                    {formatNumber(dash?.debt?.accounts ?? 0)}
                  </strong>
                </div>
                <div className="tb-card tb-kpi-mini">
                  <span className="tb-muted">Tổng số tiền nợ</span>
                  <strong className="tb-fig" style={{ fontSize: 22 }}>
                    {formatMoney(dash?.debt?.total ?? 0)}
                  </strong>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* Khối Khai thác */}
      {hasOps ? (
        <div style={{ display: "grid", gap: 20 }}>
          {hasBoth ? <h2 className="tb-block-title" style={{ margin: 0 }}>Khai thác</h2> : null}
          <AttentionListBlock
            title="Cần xử lý"
            items={opsItems}
            loading={centerLoading}
            error={centerError}
            onRetry={() => void reloadCenter()}
            onNavigate={onNavigate}
          />

          <section className="tb-card tb-dv-section" aria-label="Mạng lưới hôm nay">
            <div className="tb-dv-section-head">
              <h2 className="tb-dv-section-title">Mạng lưới hôm nay</h2>
              <Button size="table" variant="secondary" onClick={() => onNavigate?.("/center/reports?tab=adherence")}>
                Xem báo cáo đúng lịch
              </Button>
            </div>
            {adherenceRes.loading && !adherenceRes.data ? (
              <p className="tb-muted">Đang tải tiến độ các tuyến hôm nay...</p>
            ) : adherenceRes.error ? (
              <LoadError error={adherenceRes.error} onRetry={() => void adherenceRes.reload()} />
            ) : networkRows.length === 0 ? (
              <p className="tb-muted" style={{ margin: 0 }}>
                Chưa có chuyến theo kế hoạch nào trong hôm nay.
              </p>
            ) : (
              <DataTable className="tb-table--r58" columns={networkCols} rows={networkRows} caption="Mạng lưới hôm nay" />
            )}
          </section>

          <section className="tb-card tb-dv-section" aria-label="Đơn vị vận tải">
            <div className="tb-dv-section-head">
              <h2 className="tb-dv-section-title">Đơn vị vận tải</h2>
              <Button size="table" variant="secondary" onClick={() => onNavigate?.("/center/companies")}>
                Tất cả đơn vị
              </Button>
            </div>
            {(companiesRes.loading && !companiesRes.data) || (dashRes.loading && !dash) ? (
              <StateView kind="loading" />
            ) : companiesRes.error ? (
              <LoadError error={companiesRes.error} onRetry={() => void companiesRes.reload()} />
            ) : companyRows.length === 0 ? (
              <p className="tb-muted" style={{ margin: 0 }}>
                Chưa có đơn vị vận tải nào.
              </p>
            ) : (
              <DataTable className="tb-table--r58" columns={companyCols} rows={companyRows} caption="Đơn vị vận tải" />
            )}
          </section>
        </div>
      ) : null}
    </section>
  );
}
