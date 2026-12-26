import React, { useCallback, useState } from "react";
import type { AdminAssignment, AdminUser, RouteSummary, VehicleItem } from "@ticketbus/api-client";
import {
  AlertBanner,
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
import { errorText } from "../features/errors";
import { addDaysIso, formatShortDate, getMondayOfWeek } from "../features/format";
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
  routes: RouteSummary[];
  vehicles: VehicleItem[];
}

function weeklyHoursOf(assignments: AdminAssignment[], userId: string): number {
  const sec = assignments
    .filter((a) => a.user_id === userId && a.status !== "CANCELLED")
    .reduce((sum, a) => sum + Math.max(0, (Date.parse(a.end_at) - Date.parse(a.start_at)) / 1000), 0);
  return Math.round((sec / 3600) * 10) / 10;
}

export function WeeklySchedulePage() {
  const [weekStart, setWeekStart] = useState(() => getMondayOfWeek(0));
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
      const [staff, assignments, routes, vehiclesRes] = await Promise.all([
        all((cursor) => api.listAdminUsers({ status: "ACTIVE", limit: 100, cursor })),
        all((cursor) => api.listAdminAssignments({ week_start: weekStart, limit: 100, cursor })),
        api.listPublicRoutes(),
        api.listVehicles().catch(() => ({ items: [] as VehicleItem[] })),
      ]);
      return { staff, assignments, routes: routes.items, vehicles: vehiclesRes.items };
    }, [api, weekStart]),
  );

  const [assign, setAssign] = useState<{ user: AdminUser; date: string } | null>(null);
  const [role, setRole] = useState<"CREW" | "CASHIER">("CREW");
  const [routeId, setRouteId] = useState("");
  const [slot, setSlot] = useState<Slot>("MORNING");
  const [duty, setDuty] = useState<"DRIVER" | "ATTENDANT">("ATTENDANT");
  const [posHolder, setPosHolder] = useState(true);
  const [plate, setPlate] = useState("");
  const [partnerUserId, setPartnerUserId] = useState("");
  const [counter, setCounter] = useState("Quầy bến A");
  const [cancel, setCancel] = useState<AdminAssignment | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const data = res.data;
  const days = DAY_LABELS.map((label, i) => ({ label, date: addDaysIso(weekStart, i) }));
  const active = data?.assignments.filter((a) => a.status !== "CANCELLED") ?? [];
  const route = routeId || data?.routes[0]?.id || "";
  const validVehicles = (data?.vehicles ?? []).filter((v) => v.status === "ACTIVE" && !v.badge_expired);
  const effectivePlate = plate || validVehicles[0]?.plate || "";

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!assign) return;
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
        setAssign(null);
        await res.reload();
      } catch (err) {
        setFormError(errorText(err, "Không gán được ca."));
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
              {data.staff.map((u) => (
                <tr key={u.id}>
                  <th scope="row">
                    {u.full_name || u.username}
                    <span>
                      {staffLabel(u, data.assignments)} · {weeklyHoursOf(data.assignments, u.id)}h/tuần
                    </span>
                  </th>
                  {days.map((d) => {
                    const items = assignmentsOn(data.assignments, u.id, d.date);
                    const where = `${u.full_name}, ${d.label} ${formatShortDate(d.date)}`;
                    return (
                      <td key={d.date}>
                        <div className={items.length > 1 ? "tb-shift-pair" : undefined}>
                          {items.map((a) => {
                            const cell = cellText(a);
                            return (
                              <button
                                key={a.id}
                                type="button"
                                className={`tb-shift tb-shift--${cell.tone}`}
                                aria-label={`Hủy ca ${cell.top} ${cell.sub} của ${where}`}
                                onClick={() => setCancel(a)}
                              >
                                <span>{cell.top}</span>
                                <span className="tb-shift-sub">{cell.sub}</span>
                              </button>
                            );
                          })}
                          {!items.length ? (
                            <button
                              type="button"
                              className="tb-shift"
                              aria-label={`Gán ca cho ${where}`}
                              onClick={() => {
                                setRole(
                                  u.roles.some((r) => r.role === "CREW") ? "CREW" : "CASHIER",
                                );
                                setFormError(null);
                                setAssign({ user: u, date: d.date });
                              }}
                            />
                          ) : null}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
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
                <FormField id="assign-route" label="Tuyến">
                  <select
                    id="assign-route"
                    className="tb-select"
                    value={route}
                    onChange={(e) => setRouteId(e.target.value)}
                    required
                  >
                    {data.routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.ref} — {r.name}
                      </option>
                    ))}
                  </select>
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
                          {v.plate} ({v.seats} ghế · phù hiệu tới {v.badge_expires_on})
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
                          {s.full_name || s.username} ({weeklyHoursOf(data.assignments, s.id)}h/tuần)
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
            {formError ? <AlertBanner tone="error">{formError}</AlertBanner> : null}
            <div className="tb-modal-actions">
              <Button variant="secondary" disabled={busy} onClick={() => setAssign(null)}>
                Hủy
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Đang lưu..." : "Gán ca"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      <ConfirmModal
        open={cancel !== null}
        title="Hủy phân công ca?"
        description={
          cancel
            ? `Hủy ca ngày ${formatShortDate(cancel.start_at.slice(0, 10))} của ${cancel.user_name}.`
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
