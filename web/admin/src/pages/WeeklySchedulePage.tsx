import React, { useCallback, useEffect, useState } from "react";
import type { AdminAssignment, AdminUser, CompanyRouteItem, VehicleItem } from "@ticketbus/api-client";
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
import { addDaysIso, formatClock, formatShortDate, formatVnDate, getMondayOfWeek, todayIsoLocal } from "../features/format";
import { useResource } from "../features/list/useResource";
import {
  assignmentsOn,
  buildAssignment,
  cellText,
  partnerOf,
  SLOTS,
  staffLabel,
  type Slot,
} from "../features/schedule/week";

const DAY_LABELS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

interface Week {
  staff: AdminUser[];
  assignments: AdminAssignment[];
  vehicles: VehicleItem[];
  maxWeekHours: number;
}

function weeklyHoursOf(assignments: AdminAssignment[], userId: string): number {
  const sec = assignments
    .filter((a) => a.user_id === userId && a.status !== "CANCELLED" && a.status !== "NEEDS_REPLACEMENT")
    .reduce((sum, a) => sum + Math.max(0, (Date.parse(a.end_at) - Date.parse(a.start_at)) / 1000), 0);
  return Math.round((sec / 3600) * 10) / 10;
}

const ASSIGNMENT_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Chưa gán",
  PUBLISHED: "Chưa mở",
  OPEN: "Đang chạy",
  DONE: "Đã kết",
  NEEDS_REPLACEMENT: "Cần người thay",
  CANCELLED: "Đã hủy",
};

export function WeeklySchedulePage() {
  const thisMonday = getMondayOfWeek(0);
  const [weekStart, setWeekStart] = useState(() => thisMonday);
  const end = addDaysIso(weekStart, 6);

  return (
    <section className="tb-page" aria-labelledby="ad2-title">
      {/* key: đổi tuần thì tải lại từ đầu, ca của tuần cũ không hiện dưới tiêu đề tuần mới */}
      <WeekBoard key={weekStart} weekStart={weekStart}>
        {(subtitle) => (
          <PageHeader
            id="ad2-title"
            title={`Phân ca tuần ${formatShortDate(weekStart)} đến ${formatShortDate(end)}`}
            subtitle={subtitle}
          >
            <Button variant="secondary" onClick={() => setWeekStart((w) => addDaysIso(w, -7))}>
              Tuần trước
            </Button>
            <Button
              variant="secondary"
              disabled={weekStart === thisMonday}
              onClick={() => setWeekStart(thisMonday)}
            >
              Tuần này
            </Button>
            <Button variant="secondary" onClick={() => setWeekStart((w) => addDaysIso(w, 7))}>
              Tuần sau
            </Button>
          </PageHeader>
        )}
      </WeekBoard>
    </section>
  );
}

function WeekBoard({
  weekStart,
  children,
}: {
  weekStart: string;
  children: (subtitle: string) => React.ReactNode;
}) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const res = useResource<Week>(
    useCallback(async () => {
      // Lịch tuần cần đủ người và ca nên đi hết các trang.
      const all = async <T,>(
        page: (cursor?: string) => Promise<{ items: T[]; next_cursor: string | null }>,
      ) => {
        const items: T[] = [];
        let cursor: string | undefined;
        do {
          const res = await page(cursor);
          items.push(...res.items);
          cursor = res.next_cursor ?? undefined;
        } while (cursor);
        return items;
      };
      const [staff, assignments, vehiclesRes, opsRes] = await Promise.all([
        all((cursor) => api.listAdminUsers({ status: "ACTIVE", limit: 100, cursor })),
        all((cursor) => api.listAdminAssignments({ week_start: weekStart, limit: 100, cursor })),
        api.listVehicles().catch(() => ({ items: [] as VehicleItem[] })),
        api.getOpsSettings().catch(() => ({ settings: {} as Record<string, string> })),
      ]);
      const rawMax = Number(opsRes.settings?.MAX_WORK_HOURS_WEEK);
      const maxWeekHours = Number.isFinite(rawMax) && rawMax > 0 ? rawMax : 48;
      return { staff, assignments, vehicles: vehiclesRes.items, maxWeekHours };
    }, [api, weekStart]),
  );

  const [assign, setAssign] = useState<{ user: AdminUser; date: string } | null>(null);
  const [dayRoutes, setDayRoutes] = useState<CompanyRouteItem[]>([]);
  const [dayRoutesLoading, setDayRoutesLoading] = useState(false);
  const [role, setRole] = useState<"CREW" | "CASHIER">("CREW");
  const [routeId, setRouteId] = useState("");
  const [slot, setSlot] = useState<Slot>("MORNING");
  const [duty, setDuty] = useState<"DRIVER" | "ATTENDANT">("ATTENDANT");
  const [posHolder, setPosHolder] = useState(true);
  const [plate, setPlate] = useState("");
  const [partnerUserId, setPartnerUserId] = useState("");
  const [counter, setCounter] = useState("Quầy bến A");
  const [overrideReason, setOverrideReason] = useState("");
  const [softWarning, setSoftWarning] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminAssignment | null>(null);
  const [cancel, setCancel] = useState<AdminAssignment | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!assign) {
      setDayRoutes([]);
      return;
    }
    let cancelled = false;
    setDayRoutesLoading(true);
    api
      .listCompanyRoutes({ date: assign.date })
      .then((r) => {
        if (cancelled) return;
        setDayRoutes(r.items);
        setRouteId((prev) => (r.items.some((x) => x.id === prev) ? prev : (r.items[0]?.id ?? "")));
      })
      .catch(() => {
        if (!cancelled) setDayRoutes([]);
      })
      .finally(() => {
        if (!cancelled) setDayRoutesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, assign]);

  const data = res.data;
  const maxWeekHours = data?.maxWeekHours ?? 48;
  const today = todayIsoLocal();
  const days = DAY_LABELS.map((label, i) => ({ label, date: addDaysIso(weekStart, i) }));
  const active = data?.assignments.filter((a) => a.status !== "CANCELLED") ?? [];
  const route = dayRoutes.some((r) => r.id === routeId) ? routeId : (dayRoutes[0]?.id ?? "");
  const validVehicles = (data?.vehicles ?? []).filter((v) => v.status === "ACTIVE" && !v.badge_expired);
  const effectivePlate = plate || validVehicles[0]?.plate || "";

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!assign) return;
    if (softWarning && !overrideReason.trim()) {
      setFormError("Vui lòng nhập lý do ghi đè để lưu ca vi phạm ràng buộc mềm.");
      return;
    }
    setFormError(null);
    setMsg(null);
    await run(async () => {
      try {
        await api.createAdminAssignment(
          buildAssignment({
            userId: assign.user.id,
            role,
            date: assign.date,
            slot,
            duty,
            posHolder,
            routeId: route,
            plate: effectivePlate,
            counter,
            overrideReason: overrideReason.trim() || undefined,
          }),
        );
        const withPartner = role === "CREW" && partnerUserId && partnerUserId !== assign.user.id;
        let partnerError: string | null = null;
        if (withPartner) {
          try {
            await api.createAdminAssignment(
              buildAssignment({
                userId: partnerUserId,
                role: "CREW",
                date: assign.date,
                slot,
                ...partnerOf(duty, posHolder),
                routeId: route,
                plate: effectivePlate,
                counter,
                overrideReason: overrideReason.trim() || undefined,
              }),
            );
          } catch (err) {
            partnerError = errorText(err, "Không gán được ca.");
          }
        }
        const partnerName = data?.staff.find((s) => s.id === partnerUserId)?.full_name ?? "người đi cùng";
        setMsg(
          partnerError
            ? { tone: "error", text: `${assign.user.full_name} ĐÃ được gán ca. Chưa gán được ${partnerName}: ${partnerError}` }
            : {
                tone: "ok",
                text: withPartner
                  ? `Đã gán ca cho ${assign.user.full_name} và ${partnerName} trên xe ${effectivePlate}.`
                  : `Đã gán ca cho ${assign.user.full_name}.`,
              },
        );
        setPartnerUserId("");
        setOverrideReason("");
        setSoftWarning(null);
        setAssign(null);
        await res.reload();
      } catch (err) {
        const soft = softConstraintDetail(err);
        if (soft) {
          setSoftWarning(soft);
          setFormError(null);
        } else {
          setFormError(errorText(err, "Không gán được ca."));
        }
      }
    });
  }

  async function cancelShift() {
    if (!cancel) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.cancelAdminAssignment(cancel.id);
        setMsg({ tone: "ok", text: "Đã hủy phân công ca." });
        setDetail(null);
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không hủy được ca.") });
      }
      setCancel(null);
    });
  }

  return (
    <>
      {children(data ? `Đã phân ${active.length} ca trong tuần` : "Lịch làm việc trong tuần")}
      {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}

      {!data ? (
        res.error ? (
          <LoadError error={res.error} onRetry={() => void res.reload()} />
        ) : (
          <StateView kind="loading" />
        )
      ) : !data.staff.length ? (
        <StateView kind="empty" title="Chưa có nhân viên đang làm" />
      ) : (
        <div className="tb-table-wrap tb-shift-wrap">
          <table className="tb-schedule">
            <caption className="tb-sr-only">Lịch phân ca theo nhân viên và ngày</caption>
            <thead>
              <tr>
                <th scope="col">
                  <span className="tb-sr-only">Nhân viên</span>
                </th>
                {days.map((d) => (
                  <th key={d.date} scope="col">
                    {d.label} {d.date.slice(8)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.staff.map((u) => {
                const weekHours = weeklyHoursOf(data.assignments, u.id);
                const overWeek = weekHours > maxWeekHours;
                return (
                <tr key={u.id}>
                  <th scope="row">
                    {u.full_name || u.username}
                    <span>
                      {staffLabel(u, data.assignments)} ·{" "}
                      <span className="tb-num">
                        {weekHours}/{maxWeekHours} giờ
                      </span>
                    </span>
                    {overWeek ? (
                      <div style={{ marginTop: 4 }}>
                        <Badge tone="xau">Vượt ngưỡng giờ tuần</Badge>
                      </div>
                    ) : null}
                  </th>
                  {days.map((d) => {
                    const items = assignmentsOn(data.assignments, u.id, d.date);
                    const where = `${u.full_name}, ${d.label} ${formatShortDate(d.date)}`;
                    const isPast = d.date < today;
                    return (
                      <td key={d.date}>
                        <div className={items.length > 0 ? "tb-shift-pair" : undefined}>
                          {items.map((a) => {
                            const cell = cellText(a);
                            return (
                              <button
                                key={a.id}
                                type="button"
                                className={`tb-shift tb-shift--${cell.tone}`}
                                aria-label={`Xem chi tiết ca ${cell.top} ${cell.sub} của ${where}`}
                                onClick={() => setDetail(a)}
                              >
                                <span>{cell.top}</span>
                                <span className="tb-shift-sub">{cell.sub}</span>
                              </button>
                            );
                          })}
                          {!isPast ? (
                            <button
                              type="button"
                              className={items.length > 0 ? "tb-shift-add" : "tb-shift"}
                              aria-label={`Thêm ca cho ${where}`}
                              onClick={() => {
                                setRole(
                                  u.roles.some((r) => r.role === "CREW") ? "CREW" : "CASHIER",
                                );
                                setFormError(null);
                                setSoftWarning(null);
                                setOverrideReason("");
                                setAssign({ user: u, date: d.date });
                              }}
                            >
                              {items.length > 0 ? "+ Thêm ca" : null}
                            </button>
                          ) : !items.length ? (
                            <button
                              type="button"
                              className="tb-shift"
                              disabled
                              aria-label={`Ngày đã qua: ${where}`}
                            />
                          ) : null}
                        </div>
                      </td>
                    );
                  })}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {assign && data ? (
        <Modal
          title={`Gán ca cho ${assign.user.full_name} (${formatShortDate(assign.date)})`}
          busy={busy}
          onClose={() => setAssign(null)}
        >
          <p className="tb-muted" style={{ marginTop: 0, marginBottom: 12 }}>
            Tổng giờ tuần này của nhân viên:{" "}
            <strong className="tb-num">
              {weeklyHoursOf(data.assignments, assign.user.id)}/{maxWeekHours} giờ
            </strong>
            {weeklyHoursOf(data.assignments, assign.user.id) > maxWeekHours ? " (vượt ngưỡng giờ tuần)" : ""}
          </p>
          <form onSubmit={create}>
            <FormField id="assign-role" label="Vai trò của ca">
              <select
                id="assign-role"
                className="tb-select"
                value={role}
                onChange={(e) => setRole(e.target.value as "CREW" | "CASHIER")}
              >
                {assign.user.roles.some((r) => r.role === "CREW") ? (
                  <option value="CREW">Nhân viên xe (POS)</option>
                ) : null}
                {assign.user.roles.some((r) => r.role === "CASHIER") ? (
                  <option value="CASHIER">Thu ngân (quầy)</option>
                ) : null}
              </select>
            </FormField>
            <FormField id="assign-slot" label="Khung giờ">
              <select
                id="assign-slot"
                className="tb-select"
                value={slot}
                onChange={(e) => setSlot(e.target.value as Slot)}
              >
                {Object.entries(SLOTS).map(([key, s]) => (
                  <option key={key} value={key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </FormField>
            {role === "CREW" ? (
              <>
                <FormField id="assign-route" label="Tuyến có hợp đồng hiệu lực">
                  {dayRoutesLoading ? (
                    <p className="tb-muted">Đang tải danh sách tuyến của đơn vị...</p>
                  ) : dayRoutes.length === 0 ? (
                    <AlertBanner tone="warn">
                      Đơn vị không có tuyến nào còn hợp đồng hiệu lực vào ngày {formatVnDate(assign.date)}.
                    </AlertBanner>
                  ) : (
                    <select
                      id="assign-route"
                      className="tb-select"
                      value={route}
                      onChange={(e) => setRouteId(e.target.value)}
                      required
                    >
                      {dayRoutes.map((r) => (
                        <option key={r.id} value={r.id}>
                          Tuyến {r.ref} — {r.name}
                        </option>
                      ))}
                    </select>
                  )}
                </FormField>
                <FormField id="assign-plate" label="Biển số xe hợp lệ">
                  {validVehicles.length > 0 ? (
                    <select
                      id="assign-plate"
                      className="tb-select"
                      value={effectivePlate}
                      onChange={(e) => setPlate(e.target.value)}
                      required
                    >
                      {validVehicles.map((v) => (
                        <option key={v.id} value={v.plate}>
                          {v.plate} ({v.seats} ghế · phù hiệu tới {formatVnDate(v.badge_expires_on)})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="assign-plate"
                      className="tb-input"
                      value={plate}
                      onChange={(e) => setPlate(e.target.value)}
                      placeholder="51B-123.45"
                      maxLength={32}
                      pattern=".*\S.*"
                      title="Nhập biển số xe"
                      required
                    />
                  )}
                </FormField>
                <FormField id="assign-partner" label={`Gán kèm ${duty === "DRIVER" ? "Tiếp viên" : "Tài xế"}${posHolder ? "" : " (giữ POS)"}, tùy chọn`}>
                  <select
                    id="assign-partner"
                    className="tb-select"
                    value={partnerUserId}
                    onChange={(e) => setPartnerUserId(e.target.value)}
                  >
                    <option value="">— Không gán kèm —</option>
                    {data.staff
                      .filter((s) => s.id !== assign.user.id && s.roles.some((r) => r.role === "CREW"))
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.full_name || s.username} ({weeklyHoursOf(data.assignments, s.id)}/{maxWeekHours} giờ)
                        </option>
                      ))}
                  </select>
                </FormField>
                <FormField id="assign-duty" label="Nhiệm vụ">
                  <select
                    id="assign-duty"
                    className="tb-select"
                    value={duty}
                    onChange={(e) => {
                      const next = e.target.value as "DRIVER" | "ATTENDANT";
                      setDuty(next);
                      setPosHolder(next === "ATTENDANT");
                    }}
                  >
                    <option value="ATTENDANT">Tiếp viên</option>
                    <option value="DRIVER">Tài xế</option>
                  </select>
                </FormField>
                <FormField id="assign-pos" label="Máy POS">
                  <select
                    id="assign-pos"
                    className="tb-select"
                    value={posHolder ? "yes" : "no"}
                    onChange={(e) => setPosHolder(e.target.value === "yes")}
                  >
                    <option value="yes">Giữ máy POS trong ca</option>
                    <option value="no">Không giữ máy</option>
                  </select>
                </FormField>
              </>
            ) : (
              <FormField id="assign-counter" label="Vị trí quầy">
                <input
                  id="assign-counter"
                  className="tb-input"
                  value={counter}
                  onChange={(e) => setCounter(e.target.value)}
                  required
                />
              </FormField>
            )}
            {softWarning ? (
              <>
                <AlertBanner tone="warn">{softWarning}</AlertBanner>
                <FormField id="assign-override" label="Lý do ghi đè ràng buộc mềm *">
                  <input
                    id="assign-override"
                    className="tb-input"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Ví dụ: Tăng cường xe giờ cao điểm"
                    required
                  />
                </FormField>
              </>
            ) : null}
            {formError ? <AlertBanner tone="error">{formError}</AlertBanner> : null}
            <div className="tb-modal-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setAssign(null)}>
                Hủy
              </Button>
              <Button
                type="submit"
                disabled={busy || (role === "CREW" && (dayRoutesLoading || !route))}
              >
                {busy ? "Đang lưu..." : softWarning ? "Vẫn lưu kèm lý do" : "Gán ca"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {detail ? (
        <Modal
          title={`Chi tiết ca — ${detail.user_name}`}
          busy={busy}
          onClose={() => setDetail(null)}
        >
          <dl className="tb-kv-list">
            <div>
              <dt>Ngày và giờ</dt>
              <dd className="tb-num">
                {formatVnDate(detail.start_at.slice(0, 10))} · {formatClock(detail.start_at)} – {formatClock(detail.end_at)}
              </dd>
            </div>
            <div>
              <dt>{detail.role === "CASHIER" ? "Quầy" : "Tuyến"}</dt>
              <dd>
                {detail.role === "CASHIER"
                  ? detail.counter_location || "Quầy vé"
                  : detail.route
                    ? `Tuyến ${detail.route.ref} — ${detail.route.name}`
                    : "—"}
              </dd>
            </div>
            {detail.role === "CREW" ? (
              <>
                <div>
                  <dt>Xe</dt>
                  <dd className="tb-num">{detail.vehicle_plate ?? "—"}</dd>
                </div>
                <div>
                  <dt>Nhiệm vụ</dt>
                  <dd>{detail.duty === "DRIVER" ? "Tài xế" : "Tiếp viên"}</dd>
                </div>
                <div>
                  <dt>Giữ máy POS</dt>
                  <dd>{detail.pos_holder ? "Có giữ máy POS" : "Không giữ máy"}</dd>
                </div>
              </>
            ) : null}
            <div>
              <dt>Trạng thái</dt>
              <dd>
                <Badge
                  tone={
                    detail.status === "OPEN" || detail.status === "DONE"
                      ? "tot"
                      : detail.status === "NEEDS_REPLACEMENT"
                        ? "xau"
                        : "cho"
                  }
                >
                  {ASSIGNMENT_STATUS_LABELS[detail.status] ?? detail.status}
                </Badge>
              </dd>
            </div>
          </dl>
          <div className="tb-modal-actions">
            <Button variant="secondary" onClick={() => setDetail(null)}>
              Đóng
            </Button>
            {detail.status === "DRAFT" || detail.status === "PUBLISHED" ? (
              <Button variant="danger" disabled={busy} onClick={() => setCancel(detail)}>
                Hủy ca
              </Button>
            ) : null}
          </div>
        </Modal>
      ) : null}

      <ConfirmModal
        open={cancel !== null}
        title="Hủy phân công ca?"
        description={
          cancel
            ? `Hủy ca ngày ${formatVnDate(cancel.start_at.slice(0, 10))} (${formatClock(cancel.start_at)} – ${formatClock(cancel.end_at)}) của ${cancel.user_name}.`
            : ""
        }
        confirmLabel="Hủy ca"
        danger
        busy={busy}
        onCancel={() => setCancel(null)}
        onConfirm={() => void cancelShift()}
      />
    </>
  );
}
