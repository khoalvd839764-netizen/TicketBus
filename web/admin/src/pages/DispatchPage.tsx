import React, { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AdminAssignment,
  CompanyRouteItem,
  DispatchShiftItem,
  ReplacementStaff,
  ShiftPlannedTripItem,
  VehicleItem,
} from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmModal,
  FormField,
  LoadError,
  Modal,
  PageHeader,
  StateView,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText, softConstraintDetail } from "../features/errors";
import { addDaysIso, formatClock, formatTimeRange, formatVnDate, todayIsoLocal } from "../features/format";
import { useResource } from "../features/list/useResource";
import {
  computeBarGeometry,
  computeNowLinePct,
  computeTimelineWindow,
  formatTickHour,
  groupTimelineRows,
} from "../features/schedule/timeline";

const STATUS_LABEL: Record<string, string> = {
  OPEN: "Đang chạy",
  PUBLISHED: "Chưa mở",
  DRAFT: "Chưa gán",
  DONE: "Đã kết",
  NEEDS_REPLACEMENT: "Cần người thay",
};

const DUTY_LABEL: Record<string, string> = {
  DRIVER: "Tài xế",
  ATTENDANT: "Tiếp viên",
  CASHIER: "Thu ngân",
};

function mondayOfIso(dateIso: string): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = (dt.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(y, m - 1, d - wd)).toISOString().slice(0, 10);
}

function weeklyHoursOf(assignments: AdminAssignment[], userId: string): number {
  const sec = assignments
    .filter((a) => a.user_id === userId && a.status !== "CANCELLED" && a.status !== "NEEDS_REPLACEMENT")
    .reduce((sum, a) => sum + Math.max(0, (Date.parse(a.end_at) - Date.parse(a.start_at)) / 1000), 0);
  return Math.round((sec / 3600) * 10) / 10;
}

function statusTone(status: string): "tot" | "xau" | "cho" | "trung-tinh" {
  if (status === "OPEN") return "tot";
  if (status === "DONE") return "trung-tinh";
  if (status === "NEEDS_REPLACEMENT") return "xau";
  return "cho";
}

function barClass(status: string): string {
  if (status === "OPEN") return "tb-tl-bar--open";
  if (status === "DONE") return "tb-tl-bar--done";
  if (status === "NEEDS_REPLACEMENT") return "tb-tl-bar--missing";
  return "tb-tl-bar--waiting";
}

export function DispatchPage({
  readOnly = false,
  companyId,
  search = "",
}: {
  readOnly?: boolean;
  companyId?: string;
  /** `?date=YYYY-MM-DD&shift=<id>`: mở đúng ngày và chọn sẵn ca (từ Tổng quan). */
  search?: string;
}) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const today = todayIsoLocal();
  const linked = new URLSearchParams(search);
  const linkedDate = linked.get("date") ?? "";
  const [workDate, setWorkDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(linkedDate) ? linkedDate : today);
  const [viewMode, setViewMode] = useState<"timeline" | "list">(() =>
    typeof window !== "undefined" && window.innerWidth < 900 ? "list" : "timeline",
  );
  const [selectedId, setSelectedId] = useState<string | null>(linked.get("shift"));
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Cập nhật vạch giờ hiện tại mỗi phút
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Sinh ca từ lịch chạy
  const [showGen, setShowGen] = useState(false);
  const [genRouteId, setGenRouteId] = useState("");
  const [genVehicles, setGenVehicles] = useState("2");

  // Báo vắng (hỏi lại + lý do) & bỏ báo vắng
  const [absentItem, setAbsentItem] = useState<DispatchShiftItem | null>(null);
  const [absentReason, setAbsentReason] = useState("");
  const [unmarkItem, setUnmarkItem] = useState<DispatchShiftItem | null>(null);

  // Chọn người thay (B3)
  const [replacingItem, setReplacingItem] = useState<DispatchShiftItem | null>(null);
  const [replacements, setReplacements] = useState<ReplacementStaff[]>([]);
  const [selectedRepl, setSelectedRepl] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [replaceSoftWarning, setReplaceSoftWarning] = useState<string | null>(null);

  // Đổi xe (A7)
  const [swappingItem, setSwappingItem] = useState<DispatchShiftItem | null>(null);
  const [swapPlate, setSwapPlate] = useState("");
  const [swapReason, setSwapReason] = useState("");

  // Chuyển chuyến giữa hai ca (B7)
  const [movingItem, setMovingItem] = useState<DispatchShiftItem | null>(null);
  const [moveTrips, setMoveTrips] = useState<ShiftPlannedTripItem[]>([]);
  const [moveTripsLoading, setMoveTripsLoading] = useState(false);
  const [pickedTripIds, setPickedTripIds] = useState<string[]>([]);
  const [moveTargetId, setMoveTargetId] = useState("");

  const dispatchRes = useResource<{ date: string; items: DispatchShiftItem[] }>(
    useCallback(() => api.getDispatchToday({ date: workDate, company_id: companyId }), [api, workDate, companyId]),
  );
  const routesRes = useResource<{ date: string; items: CompanyRouteItem[] }>(
    useCallback(() => api.listCompanyRoutes({ date: workDate, company_id: companyId }), [api, workDate, companyId]),
  );
  const vehiclesRes = useResource<{ items: VehicleItem[] }>(
    useCallback(() => api.listVehicles({ company_id: companyId }), [api, companyId]),
  );
  const opsRes = useResource<{ settings: Record<string, string> }>(
    useCallback(() => api.getOpsSettings().catch(() => ({ settings: {} })), [api]),
  );
  const weekStart = useMemo(() => mondayOfIso(workDate), [workDate]);
  const weekAssignmentsRes = useResource<AdminAssignment[]>(
    useCallback(async () => {
      const items: AdminAssignment[] = [];
      let cursor: string | undefined;
      try {
        do {
          const res = await api.listAdminAssignments({ week_start: weekStart, limit: 100, cursor });
          items.push(...res.items);
          cursor = res.next_cursor ?? undefined;
        } while (cursor);
      } catch {
        return [];
      }
      return items;
    }, [api, weekStart]),
  );
  const rawMaxWeek = Number(opsRes.data?.settings?.MAX_WORK_HOURS_WEEK);
  const maxWeekHours = Number.isFinite(rawMaxWeek) && rawMaxWeek > 0 ? rawMaxWeek : 48;
  const weekAssignments = useMemo(() => weekAssignmentsRes.data ?? [], [weekAssignmentsRes.data]);

  const items = useMemo(() => dispatchRes.data?.items ?? [], [dispatchRes.data]);
  const selected = useMemo(
    () => items.find((x) => x.id === selectedId) ?? null,
    [items, selectedId],
  );
  const validVehicles = (vehiclesRes.data?.items ?? []).filter((v) => v.status === "ACTIVE" && !v.badge_expired);
  const swapCandidates = swappingItem ? validVehicles.filter((v) => v.plate !== swappingItem.vehicle_plate) : [];

  const timelineWin = useMemo(() => computeTimelineWindow(items, workDate), [items, workDate]);
  const timelineRows = useMemo(() => groupTimelineRows(items), [items]);
  const nowPct = computeNowLinePct(nowMs, workDate, timelineWin);

  // Tổ cùng xe (tài xế + tiếp viên) giao khung giờ với ca đang chọn
  const crewGroup = useMemo(() => {
    if (!selected || !selected.vehicle_plate) return [];
    const s0 = Date.parse(selected.start_at);
    const e0 = Date.parse(selected.end_at);
    return items.filter(
      (x) =>
        x.vehicle_plate === selected.vehicle_plate &&
        Date.parse(x.start_at) < e0 &&
        Date.parse(x.end_at) > s0,
    );
  }, [items, selected]);

  // Các ca đích hợp lệ cho B7 (cùng tuyến, cùng ngày, chưa mở/đóng, khác ca nguồn)
  const moveTargets = useMemo(() => {
    if (!movingItem || !movingItem.route) return [];
    return items.filter(
      (x) =>
        x.id !== movingItem.id &&
        x.route?.id === movingItem.route?.id &&
        !x.shift_id &&
        x.status !== "OPEN" &&
        x.status !== "DONE" &&
        x.status !== "CANCELLED",
    );
  }, [items, movingItem]);

  async function onGenerateShifts(e: React.FormEvent) {
    e.preventDefault();
    const available = routesRes.data?.items ?? [];
    const rid = available.some((r) => r.id === genRouteId) ? genRouteId : available[0]?.id;
    if (!rid) return;
    setMsg(null);
    await run(async () => {
      try {
        const res = await api.generateShifts({
          route_id: rid,
          work_date: workDate,
          num_vehicles: Math.max(1, Number(genVehicles) || 1),
        });
        const warnText = res.warnings.length ? ` Cảnh báo: ${res.warnings.join(" ")}` : "";
        setMsg({
          tone: "ok",
          text: `${res.idempotent ? "Đã có sẵn" : "Đã sinh"} ${res.items.length} ca từ lịch chạy.${warnText}`,
        });
        setShowGen(false);
        await dispatchRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể sinh ca từ lịch chạy.") });
      }
    });
  }

  async function onConfirmMarkAbsent(e: React.FormEvent) {
    e.preventDefault();
    if (!absentItem) return;
    if (!absentReason.trim()) {
      setMsg({ tone: "error", text: "Vui lòng nhập lý do báo vắng." });
      return;
    }
    const target = absentItem;
    setMsg(null);
    await run(async () => {
      try {
        const res = await api.markShiftAbsent(target.id, absentReason.trim());
        setAbsentItem(null);
        setAbsentReason("");
        setReplacingItem(target);
        setReplacements(res.replacements);
        setSelectedRepl(res.replacements[0]?.id ?? "");
        setReplaceSoftWarning(null);
        setOverrideReason("");
        setMsg({ tone: "ok", text: "Đã đánh dấu vắng. Chọn người thay hợp lệ bên dưới." });
        await dispatchRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể báo vắng ca này.") });
      }
    });
  }

  async function onConfirmUnmarkAbsent() {
    if (!unmarkItem) return;
    const target = unmarkItem;
    setMsg(null);
    await run(async () => {
      try {
        await api.unmarkShiftAbsent(target.id);
        setUnmarkItem(null);
        setMsg({ tone: "ok", text: `Đã bỏ báo vắng cho ca của ${target.user_name ?? "nhân viên"}.` });
        await dispatchRes.reload();
      } catch (err) {
        setUnmarkItem(null);
        setMsg({ tone: "error", text: errorText(err, "Không thể bỏ báo vắng ca này.") });
      }
    });
  }

  async function onOpenReplace(item: DispatchShiftItem) {
    setMsg(null);
    await run(async () => {
      try {
        const res = await api.listShiftReplacements(item.id);
        setReplacingItem(item);
        setReplacements(res.items);
        setSelectedRepl(res.items[0]?.id ?? "");
        setReplaceSoftWarning(null);
        setOverrideReason("");
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không tải được danh sách người thay.") });
      }
    });
  }

  async function onConfirmReplace() {
    if (!replacingItem || !selectedRepl) return;
    if (replaceSoftWarning && !overrideReason.trim()) {
      setMsg({ tone: "error", text: "Vui lòng nhập lý do ghi đè để tiếp tục đổi người." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.replaceShiftStaff(replacingItem.id, {
          user_id: selectedRepl,
          override_reason: overrideReason.trim() || undefined,
        });
        setMsg({ tone: "ok", text: "Đã đổi nhân viên thay thế thành công." });
        setReplacingItem(null);
        setOverrideReason("");
        setReplaceSoftWarning(null);
        await Promise.all([dispatchRes.reload(), weekAssignmentsRes.reload()]);
      } catch (err) {
        const soft = softConstraintDetail(err);
        if (soft) {
          setReplaceSoftWarning(soft);
        } else {
          setMsg({ tone: "error", text: errorText(err, "Không thể gán người thay.") });
        }
      }
    });
  }

  async function onConfirmSwapVehicle() {
    if (!swappingItem || !swapPlate) return;
    setMsg(null);
    await run(async () => {
      try {
        const res = await api.swapShiftVehicle(swappingItem.id, {
          vehicle_plate: swapPlate,
          reason: swapReason.trim() || "Xe hỏng",
        });
        setMsg({
          tone: "ok",
          text: `Đã đổi xe từ ${res.old_vehicle_plate ?? "—"} sang ${res.vehicle_plate}${res.updated_assignments > 1 ? ` (${res.updated_assignments} ca được cập nhật)` : ""}.`,
        });
        setSwappingItem(null);
        await dispatchRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể đổi xe thay thế.") });
      }
    });
  }

  async function onOpenMoveTrips(item: DispatchShiftItem) {
    setMsg(null);
    setMovingItem(item);
    setPickedTripIds([]);
    setMoveTrips([]);
    const targets = items.filter(
      (x) =>
        x.id !== item.id &&
        x.route?.id === item.route?.id &&
        !x.shift_id &&
        x.status !== "OPEN" &&
        x.status !== "DONE" &&
        x.status !== "CANCELLED",
    );
    setMoveTargetId(targets[0]?.id ?? "");
    setMoveTripsLoading(true);
    try {
      const res = await api.listShiftTrips(item.id);
      setMoveTrips(res.items);
    } catch (err) {
      setMsg({ tone: "error", text: errorText(err, "Không tải được danh sách chuyến dự kiến của ca.") });
      setMovingItem(null);
    } finally {
      setMoveTripsLoading(false);
    }
  }

  async function onConfirmMoveTrips(e: React.FormEvent) {
    e.preventDefault();
    if (!movingItem || !moveTargetId || pickedTripIds.length === 0) return;
    setMsg(null);
    await run(async () => {
      try {
        const count = pickedTripIds.length;
        await api.moveShiftTrips(moveTargetId, pickedTripIds);
        setMovingItem(null);
        setPickedTripIds([]);
        setMsg({ tone: "ok", text: `Đã chuyển ${count} chuyến dự kiến sang ca đích.` });
        await dispatchRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể chuyển chuyến sang ca đích.") });
      }
    });
  }

  const canModifySelected =
    Boolean(selected) && !readOnly && selected!.status !== "OPEN" && selected!.status !== "DONE";

  // Hộp thoại đang mở thì lỗi hiện trong hộp, không nằm khuất phía sau
  const dialogOpen = Boolean(replacingItem || absentItem || swappingItem || movingItem);

  return (
    <section className="tb-page" aria-labelledby="ad1-title">
      <PageHeader
        id="ad1-title"
        title={readOnly ? "Điều độ theo đơn vị (chỉ xem)" : "Điều độ trong ngày"}
        subtitle={`Ngày ${formatVnDate(workDate)} · Bấm vào một ca để xem tổ xe và thao tác`}
      >
        <div className="tb-dispatch-controls">
          <Button
            variant="secondary"
            size="table"
            onClick={() => {
              setWorkDate((d) => addDaysIso(d, -1));
              setSelectedId(null);
            }}
          >
            Ngày trước
          </Button>
          <Button
            variant="secondary"
            size="table"
            disabled={workDate === today}
            onClick={() => {
              setWorkDate(today);
              setSelectedId(null);
            }}
          >
            Hôm nay
          </Button>
          <Button
            variant="secondary"
            size="table"
            onClick={() => {
              setWorkDate((d) => addDaysIso(d, 1));
              setSelectedId(null);
            }}
          >
            Ngày sau
          </Button>
          <input
            type="date"
            className="tb-input tb-input--compact"
            value={workDate}
            onChange={(e) => {
              setWorkDate(e.target.value);
              setSelectedId(null);
            }}
            aria-label="Ngày điều độ"
          />
          <div className="tb-seg" role="group" aria-label="Chế độ xem điều độ">
            <button
              type="button"
              className={`tb-seg-btn${viewMode === "timeline" ? " tb-seg-btn--active" : ""}`}
              aria-pressed={viewMode === "timeline"}
              onClick={() => setViewMode("timeline")}
            >
              Bảng giờ
            </button>
            <button
              type="button"
              className={`tb-seg-btn${viewMode === "list" ? " tb-seg-btn--active" : ""}`}
              aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
            >
              Danh sách
            </button>
          </div>
          {!readOnly ? (
            <Button variant="primary" onClick={() => setShowGen((v) => !v)}>
              {showGen ? "Đóng sinh ca" : "Chia ca từ lịch chạy"}
            </Button>
          ) : null}
        </div>
      </PageHeader>

      {msg && !(dialogOpen && msg.tone === "error") ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {showGen && !readOnly ? (
        <form onSubmit={(e) => void onGenerateShifts(e)} className="tb-card" style={{ marginBottom: 20, padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Sinh ca từ lịch chạy</h3>
          {(routesRes.data?.items.length ?? 0) === 0 ? (
            <AlertBanner tone="warn">
              Đơn vị không có tuyến nào còn hợp đồng hiệu lực vào ngày {formatVnDate(workDate)}.
            </AlertBanner>
          ) : (
            <div className="tb-gen-grid">
              <FormField id="ad9-route" label="Tuyến có hợp đồng hiệu lực">
                <select
                  id="ad9-route"
                  className="tb-select"
                  value={
                    routesRes.data?.items.some((r) => r.id === genRouteId)
                      ? genRouteId
                      : (routesRes.data?.items[0]?.id ?? "")
                  }
                  onChange={(e) => setGenRouteId(e.target.value)}
                >
                  {(routesRes.data?.items ?? []).map((r) => (
                    <option key={r.id} value={r.id}>
                      Tuyến {r.ref} — {r.name}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField id="ad9-num" label="Số xe chạy">
                <input
                  id="ad9-num"
                  type="number"
                  min={1}
                  max={50}
                  className="tb-input"
                  value={genVehicles}
                  onChange={(e) => setGenVehicles(e.target.value)}
                />
              </FormField>
              <Button type="submit" variant="secondary" disabled={busy}>
                Sinh ca
              </Button>
            </div>
          )}
        </form>
      ) : null}

      {dispatchRes.loading && !dispatchRes.data ? (
        <StateView kind="loading" />
      ) : dispatchRes.error ? (
        <LoadError error={dispatchRes.error} onRetry={() => void dispatchRes.reload()} />
      ) : items.length === 0 ? (
        <StateView kind="empty" message="Chưa có ca phân công nào trong ngày này." />
      ) : (
        <div className={selected ? "tb-split-layout tb-dispatch-split" : ""}>
          <div style={{ minWidth: 0 }}>
            {viewMode === "timeline" ? (
              <div className="tb-card tb-timeline-card">
                <div className="tb-timeline-wrap">
                  <div className="tb-timeline" role="region" aria-label={`Bảng giờ điều độ ngày ${formatVnDate(workDate)}`}>
                    <div className="tb-tl-header">
                      <div className="tb-tl-row-label">Xe / Quầy</div>
                      <div className="tb-tl-track tb-tl-ticks">
                        {timelineWin.ticks.map((h) => {
                          const pct = ((h - timelineWin.startHour) * 60 / timelineWin.totalMinutes) * 100;
                          return (
                            <span key={h} className="tb-tl-tick" style={{ left: `${pct}%` }}>
                              {formatTickHour(h)}
                            </span>
                          );
                        })}
                        {nowPct !== null ? (
                          <span
                            className="tb-tl-now-label"
                            style={{ left: `${nowPct}%` }}
                            aria-hidden="true"
                          >
                            {formatClock(new Date(nowMs).toISOString())}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {timelineRows.map((row) => (
                      <div key={row.key} className="tb-tl-row">
                        <div className="tb-tl-row-label">
                          <span className="tb-num">{row.label}</span>
                        </div>
                        <div className="tb-tl-lanes">
                          {nowPct !== null ? (
                            <span
                              className="tb-tl-now"
                              style={{ left: `${nowPct}%` }}
                              aria-hidden="true"
                            />
                          ) : null}
                          {row.lanes.map((lane, lIdx) => (
                            <div key={lIdx} className="tb-tl-track">
                              {lane.map((shift) => {
                                const geom = computeBarGeometry(
                                  shift.start_at,
                                  shift.end_at,
                                  workDate,
                                  timelineWin,
                                );
                                const stLabel = STATUS_LABEL[shift.status] ?? shift.status;
                                const isSel = selected?.id === shift.id;
                                const tripsTxt = shift.planned_trips > 0
                                  ? `${shift.actual_trips}/${shift.planned_trips} chuyến`
                                  : null;
                                const srDesc = [
                                  row.label,
                                  shift.route ? `tuyến ${shift.route.ref}` : "quầy",
                                  shift.user_name ?? "chưa gán người",
                                  formatTimeRange(shift.start_at, shift.end_at),
                                  tripsTxt,
                                  stLabel,
                                ]
                                  .filter(Boolean)
                                  .join(", ");
                                return (
                                  <button
                                    key={shift.id}
                                    type="button"
                                    className={`tb-tl-bar ${barClass(shift.status)}${isSel ? " tb-tl-bar--selected" : ""}`}
                                    style={{ left: `${geom.leftPct}%`, width: `${geom.widthPct}%` }}
                                    aria-pressed={isSel}
                                    aria-label={srDesc}
                                    onClick={() => setSelectedId(shift.id)}
                                  >
                                    <span className="tb-tl-bar-main">
                                      {shift.route ? <strong>{shift.route.ref}</strong> : null}{" "}
                                      <span>
                                        {shift.status === "NEEDS_REPLACEMENT"
                                          ? `${shift.user_name ? `${shift.user_name} · ` : ""}cần người thay`
                                          : shift.user_name ?? "Chưa gán"}
                                      </span>
                                    </span>
                                    <span className="tb-tl-bar-meta">
                                      {tripsTxt ? `${tripsTxt} · ` : ""}
                                      {stLabel}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="tb-tl-legend" aria-label="Chú thích trạng thái ca">
                  <span className="tb-tl-legend-item">
                    <span className="tb-tl-swatch tb-tl-bar--open" aria-hidden="true" /> Đang chạy
                  </span>
                  <span className="tb-tl-legend-item">
                    <span className="tb-tl-swatch tb-tl-bar--waiting" aria-hidden="true" /> Chưa mở
                  </span>
                  <span className="tb-tl-legend-item">
                    <span className="tb-tl-swatch tb-tl-bar--missing" aria-hidden="true" /> Cần người thay
                  </span>
                  <span className="tb-tl-legend-item">
                    <span className="tb-tl-swatch tb-tl-bar--done" aria-hidden="true" /> Đã kết
                  </span>
                </div>
              </div>
            ) : (
              <>
                <div className="tb-dispatch-cards">
                  {items.map((it) => {
                    const stLabel = STATUS_LABEL[it.status] ?? it.status;
                    const active = selected?.id === it.id;
                    return (
                      <button
                        key={it.id}
                        type="button"
                        className={`tb-card tb-dispatch-card${active ? " tb-dispatch-card--active" : ""}`}
                        aria-pressed={active}
                        onClick={() => setSelectedId(it.id)}
                      >
                        <div className="tb-dispatch-card-top">
                          <strong>
                            {it.route ? `Tuyến ${it.route.ref}` : it.counter_location || "Quầy"}
                            {it.vehicle_plate ? ` · ${it.vehicle_plate}` : ""}
                          </strong>
                          <Badge tone={statusTone(it.status)}>{stLabel}</Badge>
                        </div>
                        <div className="tb-dispatch-card-meta">
                          <span>{it.user_name ?? "Chưa gán"}</span>
                          <span className="tb-num">
                            {formatTimeRange(it.start_at, it.end_at)}
                          </span>
                          {it.planned_trips > 0 ? (
                            <span className="tb-num">
                              {it.actual_trips}/{it.planned_trips} chuyến
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="tb-table-wrap tb-dispatch-table-wrap">
                  <table className="tb-table">
                    <caption className="tb-sr-only">Danh sách ca điều độ ngày {formatVnDate(workDate)}</caption>
                    <thead>
                      <tr>
                        <th>Tuyến / Quầy</th>
                        <th>Xe</th>
                        <th>Nhân viên</th>
                        <th>Khung giờ</th>
                        <th>Chuyến (TT/KH)</th>
                        <th>Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it) => {
                        const active = selected?.id === it.id;
                        return (
                          <tr
                            key={it.id}
                            className={active ? "tb-row--active" : ""}
                            onClick={() => setSelectedId(it.id)}
                            style={{ cursor: "pointer" }}
                          >
                            <td>
                              <button type="button" className="tb-row-btn" aria-pressed={active}>
                                {it.route ? `Tuyến ${it.route.ref}` : it.counter_location || "Quầy"}
                              </button>
                            </td>
                            <td className="tb-num">{it.vehicle_plate ?? "—"}</td>
                            <td>{it.user_name ?? "Chưa gán"}</td>
                            <td className="tb-num">
                              {formatTimeRange(it.start_at, it.end_at)}
                            </td>
                            <td className="tb-num">
                              {it.actual_trips}/{it.planned_trips}
                            </td>
                            <td>
                              <Badge tone={statusTone(it.status)}>
                                {STATUS_LABEL[it.status] ?? it.status}
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {selected ? (
            <aside className="tb-side-panel" aria-label="Chi tiết ca điều độ">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <h3 style={{ margin: 0 }}>
                  {selected.route ? `Tuyến ${selected.route.ref}` : selected.counter_location || "Ca quầy"}
                </h3>
                <Button size="table" variant="secondary" onClick={() => setSelectedId(null)}>
                  Đóng
                </Button>
              </div>
              {selected.route?.name ? (
                <p className="tb-muted" style={{ margin: "4px 0 12px" }}>
                  {selected.route.name}
                </p>
              ) : null}

              <dl className="tb-kv-list" style={{ marginBottom: 14 }}>
                <div>
                  <dt>Trạng thái</dt>
                  <dd>
                    <Badge tone={statusTone(selected.status)}>
                      {STATUS_LABEL[selected.status] ?? selected.status}
                    </Badge>
                  </dd>
                </div>
                <div>
                  <dt>Khung giờ</dt>
                  <dd className="tb-num">
                    {formatTimeRange(selected.start_at, selected.end_at)}
                  </dd>
                </div>
                <div>
                  <dt>{selected.role === "CASHIER" ? "Quầy" : "Xe"}</dt>
                  <dd className="tb-num">
                    {selected.role === "CASHIER"
                      ? selected.counter_location || "Quầy vé"
                      : selected.vehicle_plate ?? "Chưa gắn"}
                  </dd>
                </div>
                <div>
                  <dt>Nhân viên</dt>
                  <dd>
                    <strong>{selected.user_name ?? "Chưa gán"}</strong>
                    {selected.duty ? ` (${DUTY_LABEL[selected.duty] ?? selected.duty})` : ""}
                    {selected.pos_holder ? " · Giữ POS" : ""}
                  </dd>
                </div>
                {selected.user_id ? (
                  <div>
                    <dt>Giờ tuần này</dt>
                    <dd>
                      <span className="tb-num">
                        {weeklyHoursOf(weekAssignments, selected.user_id)}/{maxWeekHours} giờ
                      </span>
                      {weeklyHoursOf(weekAssignments, selected.user_id) > maxWeekHours ? (
                        <>
                          {" "}
                          <Badge tone="xau">Vượt giờ tuần</Badge>
                        </>
                      ) : null}
                    </dd>
                  </div>
                ) : null}
                {selected.route ? (
                  <div>
                    <dt>Chuyến (thực tế / kế hoạch)</dt>
                    <dd className="tb-num">
                      {selected.actual_trips} / {selected.planned_trips}
                    </dd>
                  </div>
                ) : null}
              </dl>

              {crewGroup.length > 1 ? (
                <div className="tb-info-box" style={{ marginBottom: 14 }}>
                  <h4 style={{ marginTop: 0 }}>Tổ xe cùng khung giờ</h4>
                  <div style={{ display: "grid", gap: 6 }}>
                    {crewGroup.map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        className={`tb-crew-chip${member.id === selected.id ? " tb-crew-chip--active" : ""}`}
                        onClick={() => setSelectedId(member.id)}
                      >
                        <span>
                          <strong>{DUTY_LABEL[member.duty ?? "ATTENDANT"] ?? "Nhân viên"}</strong>:{" "}
                          {member.user_name ?? "Chưa gán"}
                          {member.pos_holder ? " (giữ POS)" : ""}
                        </span>
                        <Badge tone={statusTone(member.status)}>
                          {STATUS_LABEL[member.status] ?? member.status}
                        </Badge>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {!readOnly ? (
                <div style={{ display: "grid", gap: 8 }}>
                  {canModifySelected ? (
                    <>
                      {selected.status === "NEEDS_REPLACEMENT" &&
                      selected.user_id &&
                      !selected.has_approved_absence ? (
                        <Button variant="secondary" disabled={busy} onClick={() => setUnmarkItem(selected)}>
                          Bỏ báo vắng
                        </Button>
                      ) : selected.status !== "NEEDS_REPLACEMENT" ? (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setMsg(null);
                            setAbsentItem(selected);
                            setAbsentReason("");
                          }}
                        >
                          Báo vắng
                        </Button>
                      ) : null}
                      <Button
                        variant={selected.status === "NEEDS_REPLACEMENT" ? "primary" : "secondary"}
                        disabled={busy}
                        onClick={() => void onOpenReplace(selected)}
                      >
                        {selected.status === "NEEDS_REPLACEMENT" ? "Chọn người thay" : "Đổi người"}
                      </Button>
                      {selected.route && !selected.shift_id ? (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setMsg(null);
                            setSwappingItem(selected);
                            const alts = validVehicles.filter((v) => v.plate !== selected.vehicle_plate);
                            setSwapPlate(alts[0]?.plate ?? "");
                            setSwapReason("Xe hỏng giữa ngày");
                          }}
                        >
                          Đổi xe
                        </Button>
                      ) : null}
                      {selected.route && !selected.shift_id && selected.planned_trips > 0 ? (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void onOpenMoveTrips(selected)}
                        >
                          Chuyển chuyến
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                  {selected.route && selected.status === "OPEN" ? (
                    <p className="tb-muted" style={{ margin: 0 }}>
                      Ca đang chạy: nếu xe hỏng, tiếp viên kết ca (hoặc đóng ca cưỡng bức) rồi tạo ca mới trên xe thay thế.
                    </p>
                  ) : null}
                  {selected.status === "DONE" ? (
                    <p className="tb-muted" style={{ margin: 0 }}>
                      Ca đã kết thúc.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </aside>
          ) : null}
        </div>
      )}

      {replacingItem && !readOnly ? (
        <Modal
          title="Chọn nhân viên thay thế"
          busy={busy}
          onClose={() => {
            if (!busy) {
              setReplacingItem(null);
              setReplaceSoftWarning(null);
              setOverrideReason("");
            }
          }}
        >
          <p className="tb-muted" style={{ marginBottom: 12 }}>
            Đang thay ca{" "}
            <strong>
              {replacingItem.route
                ? `Tuyến ${replacingItem.route.ref}`
                : replacingItem.counter_location || "Quầy"}
            </strong>
            {replacingItem.vehicle_plate ? ` · xe ${replacingItem.vehicle_plate}` : ""} ·{" "}
            <span className="tb-num">
              {formatTimeRange(replacingItem.start_at, replacingItem.end_at)}
            </span>{" "}
            · người hiện tại: <strong>{replacingItem.user_name ?? "Chưa gán"}</strong>.
          </p>
          {replacements.length === 0 ? (
            <AlertBanner tone="error">Không có nhân viên rảnh phù hợp trong khung giờ này.</AlertBanner>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              {replaceSoftWarning ? <AlertBanner tone="warn">{replaceSoftWarning}</AlertBanner> : null}
              <FormField id="ad1-repl" label="Nhân viên thay">
                <select
                  id="ad1-repl"
                  className="tb-select"
                  value={selectedRepl}
                  onChange={(e) => {
                    setSelectedRepl(e.target.value);
                    setReplaceSoftWarning(null);
                  }}
                >
                  {replacements.map((u) => {
                    const wh = weeklyHoursOf(weekAssignments, u.id);
                    return (
                      <option key={u.id} value={u.id}>
                        {u.full_name} {u.username ? `(${u.username}) ` : ""}— {wh}/{maxWeekHours} giờ
                      </option>
                    );
                  })}
                </select>
              </FormField>
              {replaceSoftWarning ? (
                <FormField id="ad1-ov" label="Lý do ghi đè ràng buộc mềm *">
                  <input
                    id="ad1-ov"
                    className="tb-input"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Nhập lý do để lưu dù vi phạm ngưỡng"
                    required
                  />
                </FormField>
              ) : null}
              {msg?.tone === "error" ? <AlertBanner tone="error">{msg.text}</AlertBanner> : null}
              <div className="tb-modal-actions">
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setReplacingItem(null);
                    setReplaceSoftWarning(null);
                    setOverrideReason("");
                  }}
                >
                  Hủy
                </Button>
                <Button
                  variant="primary"
                  disabled={busy || !selectedRepl || (Boolean(replaceSoftWarning) && !overrideReason.trim())}
                  onClick={() => void onConfirmReplace()}
                >
                  {replaceSoftWarning ? "Vẫn đổi kèm lý do" : "Xác nhận đổi"}
                </Button>
              </div>
            </div>
          )}
        </Modal>
      ) : null}

      {absentItem ? (
        <Modal
          title={`Báo vắng ca của ${absentItem.user_name ?? "nhân viên"}?`}
          busy={busy}
          onClose={() => {
            if (!busy) setAbsentItem(null);
          }}
        >
          <form onSubmit={(e) => void onConfirmMarkAbsent(e)}>
            <p className="tb-muted" style={{ marginBottom: 12 }}>
              Ca {absentItem.route ? `tuyến ${absentItem.route.ref}` : "quầy"}
              {absentItem.vehicle_plate ? `, xe ${absentItem.vehicle_plate}` : ""} sẽ chuyển sang trạng thái Cần người thay.
            </p>
            <FormField id="absent-reason" label="Lý do báo vắng *">
              <input
                id="absent-reason"
                className="tb-input"
                value={absentReason}
                onChange={(e) => setAbsentReason(e.target.value)}
                placeholder="Ví dụ: Nhân viên báo bận đột xuất"
                required
              />
            </FormField>
            {msg?.tone === "error" ? <AlertBanner tone="error">{msg.text}</AlertBanner> : null}
            <div className="tb-modal-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setAbsentItem(null)}>
                Hủy
              </Button>
              <Button type="submit" variant="primary" disabled={busy || !absentReason.trim()}>
                Xác nhận báo vắng
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      <ConfirmModal
        open={unmarkItem !== null}
        title="Bỏ báo vắng cho ca này?"
        description={
          unmarkItem
            ? `Khôi phục ca ${unmarkItem.route ? `tuyến ${unmarkItem.route.ref}` : "quầy"} cho ${unmarkItem.user_name ?? "nhân viên"}.`
            : ""
        }
        confirmLabel="Bỏ báo vắng"
        busy={busy}
        onCancel={() => setUnmarkItem(null)}
        onConfirm={() => void onConfirmUnmarkAbsent()}
      />

      {swappingItem ? (
        <Modal
          title={`Đổi xe thay thế (${swappingItem.vehicle_plate ?? "Chưa có xe"})`}
          busy={busy}
          onClose={() => {
            if (!busy) setSwappingItem(null);
          }}
        >
          <p className="tb-muted" style={{ marginBottom: 12 }}>
            Đổi xe cho ca tuyến {swappingItem.route?.ref ?? "—"} ({swappingItem.user_name ?? "Chưa gán"}).
            Chỉ đổi được xe của ca chưa mở.
          </p>
          {swapCandidates.length === 0 ? (
            <AlertBanner tone="warn">
              Không còn xe hợp lệ khác để thay thế cho ca này.
            </AlertBanner>
          ) : (
            <>
              <FormField id="swap-plate" label="Chọn xe thay thế hợp lệ *">
                <select
                  id="swap-plate"
                  className="tb-select"
                  value={swapPlate}
                  onChange={(e) => setSwapPlate(e.target.value)}
                >
                  {swapCandidates.map((v) => (
                    <option key={v.id} value={v.plate}>
                      {v.plate} ({v.seats} ghế · phù hiệu tới {formatVnDate(v.badge_expires_on)})
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField id="swap-reason" label="Lý do đổi xe">
                <input
                  id="swap-reason"
                  className="tb-input"
                  value={swapReason}
                  onChange={(e) => setSwapReason(e.target.value)}
                />
              </FormField>
            </>
          )}
          {msg?.tone === "error" ? <AlertBanner tone="error">{msg.text}</AlertBanner> : null}
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setSwappingItem(null)}>
              Hủy
            </Button>
            <Button
              variant="primary"
              disabled={busy || !swapPlate || swapCandidates.length === 0}
              onClick={() => void onConfirmSwapVehicle()}
            >
              Xác nhận đổi xe
            </Button>
          </div>
        </Modal>
      ) : null}

      {movingItem ? (
        <Modal
          title={`Chuyển chuyến dự kiến — Tuyến ${movingItem.route?.ref ?? "—"} (${movingItem.vehicle_plate ?? ""})`}
          busy={busy}
          onClose={() => {
            if (!busy) setMovingItem(null);
          }}
        >
          <form onSubmit={(e) => void onConfirmMoveTrips(e)} style={{ display: "grid", gap: 12 }}>
            {moveTripsLoading ? (
              <p className="tb-muted">Đang tải danh sách chuyến dự kiến...</p>
            ) : moveTrips.length === 0 ? (
              <AlertBanner tone="info">Ca này chưa có chuyến dự kiến để chuyển.</AlertBanner>
            ) : moveTargets.length === 0 ? (
              <AlertBanner tone="warn">
                Không có ca đích nào khác cùng tuyến {movingItem.route?.ref}, cùng ngày và chưa mở để chuyển chuyến sang.
              </AlertBanner>
            ) : (
              <>
                <FormField id="move-target" label="Chuyển sang ca đích *">
                  <select
                    id="move-target"
                    className="tb-select"
                    value={moveTargetId}
                    onChange={(e) => setMoveTargetId(e.target.value)}
                    required
                  >
                    {moveTargets.map((t) => (
                      <option key={t.id} value={t.id}>
                        Xe {t.vehicle_plate ?? "—"} · {t.user_name ?? "Chưa gán"} ({formatTimeRange(t.start_at, t.end_at)})
                      </option>
                    ))}
                  </select>
                </FormField>
                <div>
                  <div className="tb-field-label" style={{ marginBottom: 6 }}>
                    Chọn chuyến dự kiến cần chuyển *
                  </div>
                  <div style={{ display: "grid", gap: 6, maxHeight: 220, overflowY: "auto" }}>
                    {moveTrips.map((tr) => {
                      const checked = pickedTripIds.includes(tr.id);
                      return (
                        <label key={tr.id} className="tb-option tb-option--check">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setPickedTripIds((prev) =>
                                e.target.checked ? [...prev, tr.id] : prev.filter((x) => x !== tr.id),
                              )
                            }
                          />
                          <span>
                            <strong className="tb-num">
                              {tr.departure_time} – {tr.arrival_time}
                            </strong>{" "}
                            · Chiều {tr.direction === "OUT" ? "đi" : "về"}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
            {msg?.tone === "error" ? <AlertBanner tone="error">{msg.text}</AlertBanner> : null}
            <div className="tb-modal-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setMovingItem(null)}>
                Hủy
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={busy || moveTripsLoading || !moveTargetId || pickedTripIds.length === 0}
              >
                Chuyển {pickedTripIds.length > 0 ? `${pickedTripIds.length} chuyến` : "chuyến"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </section>
  );
}
