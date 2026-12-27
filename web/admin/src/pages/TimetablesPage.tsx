import React, { useCallback, useMemo, useState } from "react";
import type { PlannedTripItem, RouteSummary, TimetableItem } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, Modal, PageHeader, StateView, Tabs } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatVnDate, tomorrowIsoLocal } from "../features/format";
import { useResource } from "../features/list/useResource";

type DayType = "WEEKDAY" | "SATURDAY" | "SUNDAY_HOLIDAY";
type Mode = "HEADWAY" | "LIST";

const DAY_TABS: Array<{ value: DayType; label: string }> = [
  { value: "WEEKDAY", label: "Ngày thường" },
  { value: "SATURDAY", label: "Thứ bảy" },
  { value: "SUNDAY_HOLIDAY", label: "Chủ nhật, lễ" },
];

function parseHhmm(val: string): number | null {
  const m = val.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function fmtHhmm(totalMin: number): string {
  const m = ((totalMin % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function previewDepartures(opts: {
  mode: Mode;
  firstTime: string;
  lastTime: string;
  headwayMin: string;
  usePeak: boolean;
  peakHeadwayMin: string;
  peakAmStart: string;
  peakAmEnd: string;
  peakPmStart: string;
  peakPmEnd: string;
  listText: string;
}): { times: string[]; error: string | null } {
  if (opts.mode === "LIST") {
    const tokens = opts.listText
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return { times: [], error: "Nhập ít nhất một giờ xuất bến dạng HH:MM." };
    const mins = new Set<number>();
    for (const tk of tokens) {
      const p = parseHhmm(tk);
      if (p === null) return { times: [], error: `Giờ "${tk}" không hợp lệ (dùng dạng HH:MM).` };
      mins.add(p);
    }
    return { times: Array.from(mins).sort((a, b) => a - b).map(fmtHhmm), error: null };
  }

  const mFirst = parseHhmm(opts.firstTime);
  const mLast = parseHhmm(opts.lastTime);
  const hw = Number(opts.headwayMin);
  if (mFirst === null || mLast === null) return { times: [], error: "Giờ đầu và giờ cuối phải có dạng HH:MM." };
  if (mLast < mFirst) return { times: [], error: "Giờ cuối phải lớn hơn hoặc bằng giờ đầu." };
  if (!Number.isInteger(hw) || hw < 1 || hw > 240) return { times: [], error: "Tần suất thường phải từ 1 đến 240 phút." };

  let peakHw = hw;
  const peaks: Array<[number, number]> = [];
  if (opts.usePeak) {
    peakHw = Number(opts.peakHeadwayMin);
    if (!Number.isInteger(peakHw) || peakHw < 1 || peakHw > 240) {
      return { times: [], error: "Tần suất giờ cao điểm phải từ 1 đến 240 phút." };
    }
    const pairs: Array<[string, string]> = [
      [opts.peakAmStart, opts.peakAmEnd],
      [opts.peakPmStart, opts.peakPmEnd],
    ];
    for (const [s, e] of pairs) {
      if (!s.trim() && !e.trim()) continue;
      const ms = parseHhmm(s);
      const me = parseHhmm(e);
      if (ms === null || me === null || me < ms) {
        return { times: [], error: "Khung giờ cao điểm phải có dạng HH:MM và giờ kết thúc >= giờ bắt đầu." };
      }
      peaks.push([ms, me]);
    }
  }

  const out: string[] = [];
  let cur = mFirst;
  while (cur <= mLast && out.length < 300) {
    out.push(fmtHhmm(cur));
    const inPeak = peaks.some(([p0, p1]) => p0 <= cur && cur <= p1);
    cur += inPeak ? peakHw : hw;
  }
  return { times: out, error: null };
}

export function TimetablesPage() {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [dayType, setDayType] = useState<DayType>("WEEKDAY");
  const [showNew, setShowNew] = useState(false);

  // Form state
  const [routeId, setRouteId] = useState("");
  const [direction, setDirection] = useState<"OUT" | "BACK">("OUT");
  const [mode, setMode] = useState<Mode>("HEADWAY");
  const [firstTime, setFirstTime] = useState("05:30");
  const [lastTime, setLastTime] = useState("20:30");
  const [headwayMin, setHeadwayMin] = useState("15");
  const [usePeak, setUsePeak] = useState(false);
  const [peakHeadwayMin, setPeakHeadwayMin] = useState("10");
  const [peakAmStart, setPeakAmStart] = useState("06:30");
  const [peakAmEnd, setPeakAmEnd] = useState("08:30");
  const [peakPmStart, setPeakPmStart] = useState("16:30");
  const [peakPmEnd, setPeakPmEnd] = useState("18:30");
  const [listText, setListText] = useState("05:30, 06:00, 06:30, 07:00");
  const [durationMin, setDurationMin] = useState("");
  const [validFrom, setValidFrom] = useState(() => tomorrowIsoLocal());
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [affectedDates, setAffectedDates] = useState<string[]>([]);

  // Trips viewer modal
  const [viewingTt, setViewingTt] = useState<TimetableItem | null>(null);
  const [tripsLoading, setTripsLoading] = useState(false);
  const [tripsError, setTripsError] = useState<string | null>(null);
  const [trips, setTrips] = useState<PlannedTripItem[]>([]);

  const ttRes = useResource<{ items: TimetableItem[] }>(
    useCallback(() => api.listTimetables({ day_type: dayType }), [api, dayType]),
  );
  const routesRes = useResource<{ items: RouteSummary[] }>(useCallback(() => api.listPublicRoutes(), [api]));

  const minValidFrom = tomorrowIsoLocal();
  const effectiveRouteId = routeId || routesRes.data?.items[0]?.id || "";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
  const items = (ttRes.data?.items ?? []).filter((t) => !t.valid_to || t.valid_to >= today);

  const currentForSelection = useMemo(
    () =>
      items.find(
        (t) =>
          t.route_id === effectiveRouteId &&
          t.direction === direction &&
          t.day_type === dayType &&
          t.valid_from <= today,
      ) ??
      items.find((t) => t.route_id === effectiveRouteId && t.direction === direction && t.day_type === dayType) ??
      null,
    [items, effectiveRouteId, direction, dayType, today],
  );

  const preview = useMemo(
    () =>
      previewDepartures({
        mode,
        firstTime,
        lastTime,
        headwayMin,
        usePeak,
        peakHeadwayMin,
        peakAmStart,
        peakAmEnd,
        peakPmStart,
        peakPmEnd,
        listText,
      }),
    [mode, firstTime, lastTime, headwayMin, usePeak, peakHeadwayMin, peakAmStart, peakAmEnd, peakPmStart, peakPmEnd, listText],
  );

  const durNum = Number(durationMin);
  const durationError =
    !durationMin.trim() || !Number.isInteger(durNum) || durNum < 5 || durNum > 300
      ? "Bắt buộc nhập thời gian chạy một chuyến (từ 5 đến 300 phút)."
      : null;
  const dateError =
    !validFrom || validFrom <= today ? "Ngày hiệu lực phải sau hôm nay." : null;
  const formError = durationError || dateError || preview.error;

  function openConfirm(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (!effectiveRouteId) {
      setMsg({ tone: "error", text: "Chưa chọn tuyến." });
      return;
    }
    if (formError) {
      setMsg({ tone: "error", text: formError });
      return;
    }
    setConfirmOpen(true);
  }

  async function submitCreate() {
    if (!effectiveRouteId || formError) return;
    setMsg(null);
    setAffectedDates([]);
    await run(async () => {
      try {
        const peakRanges: Array<[string, string]> = [];
        if (mode === "HEADWAY" && usePeak) {
          if (peakAmStart.trim() && peakAmEnd.trim()) peakRanges.push([peakAmStart.trim(), peakAmEnd.trim()]);
          if (peakPmStart.trim() && peakPmEnd.trim()) peakRanges.push([peakPmStart.trim(), peakPmEnd.trim()]);
        }
        const created = await api.createTimetable({
          route_id: effectiveRouteId,
          direction,
          day_type: dayType,
          mode,
          ...(mode === "HEADWAY"
            ? {
                headway_rules: {
                  first_time: firstTime.trim(),
                  last_time: lastTime.trim(),
                  headway_min: Number(headwayMin),
                  duration_min: durNum,
                  ...(usePeak
                    ? {
                        peak_headway_min: Number(peakHeadwayMin),
                        peak_ranges: peakRanges,
                      }
                    : { peak_ranges: [] }),
                },
              }
            : {
                headway_rules: { duration_min: durNum },
                departure_times: preview.times,
              }),
          duration_min: durNum,
          valid_from: validFrom,
        });
        setConfirmOpen(false);
        setShowNew(false);
        setMsg({
          tone: "ok",
          text: `Đã lưu lịch chạy mới (hiệu lực từ ${formatVnDate(created.valid_from)}) và sinh ${created.trips_count} chuyến dự kiến.`,
        });
        if (created.affected_shift_dates && created.affected_shift_dates.length > 0) {
          setAffectedDates(created.affected_shift_dates);
        }
        await ttRes.reload();
      } catch (err) {
        setConfirmOpen(false);
        setMsg({ tone: "error", text: errorText(err, "Không thể tạo lịch chạy.") });
      }
    });
  }

  async function openTrips(tt: TimetableItem) {
    setViewingTt(tt);
    setTrips([]);
    setTripsError(null);
    setTripsLoading(true);
    try {
      const res = await api.listTimetableTrips(tt.id);
      setTrips(res.items);
    } catch (err) {
      setTripsError(errorText(err, "Không tải được danh sách chuyến."));
    } finally {
      setTripsLoading(false);
    }
  }

  const selectedRoute = (routesRes.data?.items ?? []).find((r) => r.id === effectiveRouteId);
  const diffTrips = currentForSelection ? preview.times.length - currentForSelection.trips_count : null;

  return (
    <section className="tb-page" aria-labelledby="tt-page-title">
      <PageHeader id="tt-page-title" title="Lịch chạy tuyến" subtitle="Thiết lập khung giờ và tần suất xuất bến theo loại ngày">
        <Button variant="primary" onClick={() => { setShowNew((v) => !v); setMsg(null); }}>
          {showNew ? "Đóng biểu mẫu" : "Thêm lịch chạy"}
        </Button>
      </PageHeader>

      <div style={{ marginBottom: 16 }}>
        <Tabs items={DAY_TABS} value={dayType} onChange={(v) => { setDayType(v); setMsg(null); }} label="Loại ngày lịch chạy" />
      </div>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {affectedDates.length > 0 ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone="warn">
            Các ngày sau đã sinh ca theo lịch cũ (hệ thống không tự đổi ca, vui lòng báo đơn vị điều chỉnh nếu cần):{" "}
            <strong>{affectedDates.map((d) => formatVnDate(d)).join(", ")}</strong>.
          </AlertBanner>
        </div>
      ) : null}

      {showNew ? (
        <form onSubmit={openConfirm} className="tb-card" style={{ marginBottom: 20, padding: 20, display: "grid", gap: 4, alignContent: "start", flex: "none" }}>
          <div className="tb-form-grid-3">
            <FormField id="tt-r" label="Tuyến">
              <select id="tt-r" className="tb-input" value={effectiveRouteId} onChange={(e) => setRouteId(e.target.value)}>
                {(routesRes.data?.items ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    Tuyến {r.ref} — {r.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="tt-dir" label="Chiều">
              <select id="tt-dir" className="tb-input" value={direction} onChange={(e) => setDirection(e.target.value as "OUT" | "BACK")}>
                <option value="OUT">Chiều đi</option>
                <option value="BACK">Chiều về</option>
              </select>
            </FormField>
            <FormField id="tt-mode" label="Cách lập lịch">
              <select id="tt-mode" className="tb-input" value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
                <option value="HEADWAY">Theo tần suất (phút/chuyến)</option>
                <option value="LIST">Theo danh sách giờ xuất bến</option>
              </select>
            </FormField>
          </div>

          {mode === "HEADWAY" ? (
            <div style={{ display: "grid", gap: 12 }}>
              <div className="tb-form-grid-3">
                <FormField id="tt-f" label="Giờ xuất bến đầu (HH:MM)">
                  <input id="tt-f" className="tb-input" value={firstTime} onChange={(e) => setFirstTime(e.target.value)} />
                </FormField>
                <FormField id="tt-l" label="Giờ xuất bến cuối (HH:MM)">
                  <input id="tt-l" className="tb-input" value={lastTime} onChange={(e) => setLastTime(e.target.value)} />
                </FormField>
                <FormField id="tt-hw" label="Tần suất thường (phút/chuyến)">
                  <input id="tt-hw" type="number" min={1} max={240} className="tb-input" value={headwayMin} onChange={(e) => setHeadwayMin(e.target.value)} />
                </FormField>
              </div>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, cursor: "pointer" }}>
                <input type="checkbox" checked={usePeak} onChange={(e) => setUsePeak(e.target.checked)} />
                <span>Áp dụng tần suất riêng cho khung giờ cao điểm</span>
              </label>
              {usePeak ? (
                <div className="tb-form-grid-3">
                  <FormField id="tt-phw" label="Tần suất cao điểm (phút/chuyến)">
                    <input id="tt-phw" type="number" min={1} max={240} className="tb-input" value={peakHeadwayMin} onChange={(e) => setPeakHeadwayMin(e.target.value)} />
                  </FormField>
                  <FormField id="tt-pam" label="Cao điểm sáng (từ – đến)">
                    <div style={{ display: "flex", gap: 6 }}>
                      <input id="tt-pam" aria-label="Bắt đầu cao điểm sáng" className="tb-input" value={peakAmStart} onChange={(e) => setPeakAmStart(e.target.value)} />
                      <input aria-label="Kết thúc cao điểm sáng" className="tb-input" value={peakAmEnd} onChange={(e) => setPeakAmEnd(e.target.value)} />
                    </div>
                  </FormField>
                  <FormField id="tt-ppm" label="Cao điểm chiều (từ – đến)">
                    <div style={{ display: "flex", gap: 6 }}>
                      <input id="tt-ppm" aria-label="Bắt đầu cao điểm chiều" className="tb-input" value={peakPmStart} onChange={(e) => setPeakPmStart(e.target.value)} />
                      <input aria-label="Kết thúc cao điểm chiều" className="tb-input" value={peakPmEnd} onChange={(e) => setPeakPmEnd(e.target.value)} />
                    </div>
                  </FormField>
                </div>
              ) : null}
            </div>
          ) : (
            <FormField id="tt-list" label="Danh sách giờ xuất bến (dạng HH:MM, cách nhau bằng dấu phẩy hoặc xuống dòng)">
              <textarea
                id="tt-list"
                className="tb-input"
                rows={3}
                value={listText}
                onChange={(e) => setListText(e.target.value)}
                placeholder="05:30, 06:00, 06:30, 07:00"
              />
            </FormField>
          )}

          <div className="tb-form-grid-2">
            <FormField id="tt-dur" label="Thời gian chạy một chuyến (phút, bắt buộc)" error={durationError ?? undefined}>
              <input
                id="tt-dur"
                type="number"
                min={5}
                max={300}
                required
                className="tb-input"
                value={durationMin}
                onChange={(e) => setDurationMin(e.target.value)}
              />
            </FormField>
            <FormField id="tt-vf" label="Hiệu lực từ (sau hôm nay)" error={dateError ?? undefined}>
              <input
                id="tt-vf"
                type="date"
                min={minValidFrom}
                required
                className="tb-input"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
              />
            </FormField>
          </div>

            <div style={{ background: "var(--mau-khoi-nen)", borderRadius: 12, padding: 14, border: "1px solid var(--mau-duong-ke)" }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Xem trước trước khi lưu</div>
            {preview.error ? (
              <p style={{ color: "var(--mau-tu-choi)", margin: 0 }}>{preview.error}</p>
            ) : (
              <div style={{ display: "grid", gap: 4, fontSize: 14 }}>
                <div>
                  Số chuyến dự kiến: <strong className="tb-num">{preview.times.length}</strong> chuyến
                  {currentForSelection ? (
                    <span>
                      {" "}
                      (bản đang có: <strong className="tb-num">{currentForSelection.trips_count}</strong> chuyến
                      {diffTrips !== null && diffTrips !== 0 ? `, chênh ${diffTrips > 0 ? `+${diffTrips}` : diffTrips}` : ", giữ nguyên số chuyến"})
                    </span>
                  ) : (
                    <span className="tb-muted"> (chưa có lịch chạy đang áp dụng cho chiều này)</span>
                  )}
                </div>
                {preview.times.length > 0 ? (
                  <div className="tb-muted">
                    Giờ đầu: <strong>{preview.times[0]}</strong> · Giờ cuối: <strong>{preview.times[preview.times.length - 1]}</strong>
                    {preview.times.length <= 12
                      ? ` · Các chuyến: ${preview.times.join(", ")}`
                      : ` · 5 chuyến đầu: ${preview.times.slice(0, 5).join(", ")} …`}
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <Button type="button" variant="secondary" onClick={() => setShowNew(false)}>
              Hủy
            </Button>
            <Button type="submit" variant="primary" disabled={busy || Boolean(formError)}>
              Xem lại &amp; lưu lịch chạy
            </Button>
          </div>
        </form>
      ) : null}

      {ttRes.loading && !ttRes.data ? (
        <StateView kind="loading" />
      ) : ttRes.error ? (
        <StateView kind="error" message={errorText(ttRes.error, "Không tải được lịch chạy.")} />
      ) : items.length === 0 ? (
        <StateView kind="empty" message="Chưa có lịch chạy cho loại ngày này." />
      ) : (
        <div className="tb-table-wrap">
          <table className="tb-table">
            <thead>
              <tr>
                <th>Tuyến</th>
                <th>Chiều</th>
                <th>Chế độ</th>
                <th>Thời lượng</th>
                <th>Số chuyến</th>
                <th>Hiệu lực từ</th>
                <th style={{ textAlign: "right" }}>Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {items.map((t) => {
                const dur = Number((t.headway_rules as { duration_min?: number } | null)?.duration_min ?? 0);
                return (
                  <tr key={t.id}>
                    <td>
                      <strong>Tuyến {t.route_ref}</strong> — {t.route_name}
                    </td>
                    <td>
                      <Badge tone="trung-tinh">{t.direction === "OUT" ? "Chiều đi" : "Chiều về"}</Badge>
                    </td>
                    <td>{t.mode === "HEADWAY" ? "Theo tần suất" : "Danh sách giờ"}</td>
                    <td className="tb-num">{dur > 0 ? `${dur} phút` : "—"}</td>
                    <td className="tb-num">{t.trips_count}</td>
                    <td className="tb-num">{formatVnDate(t.valid_from)}</td>
                    <td style={{ textAlign: "right" }}>
                      <Button size="table" variant="secondary" onClick={() => void openTrips(t)}>
                        Xem chuyến
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {confirmOpen ? (
        <Modal onClose={() => setConfirmOpen(false)} busy={busy} title="Xác nhận lưu lịch chạy mới">
          <div style={{ display: "grid", gap: 10, fontSize: 14 }}>
            <div>
              Tuyến: <strong>{selectedRoute ? `Tuyến ${selectedRoute.ref} — ${selectedRoute.name}` : effectiveRouteId}</strong> (
              {direction === "OUT" ? "Chiều đi" : "Chiều về"} · {DAY_TABS.find((d) => d.value === dayType)?.label})
            </div>
            <div>
              Hiệu lực từ: <strong>{formatVnDate(validFrom)}</strong> · Thời gian chạy: <strong>{durNum} phút/chuyến</strong>
            </div>
            <div>
              Số chuyến mới: <strong>{preview.times.length}</strong> chuyến
              {currentForSelection
                ? ` (đang chạy: ${currentForSelection.trips_count} chuyến${diffTrips ? `, ${diffTrips > 0 ? `+${diffTrips}` : diffTrips}` : ""})`
                : " (bản đầu tiên)"}
            </div>
            <p className="tb-muted" style={{ margin: 0 }}>
              Bản lịch cũ sẽ tự đóng vào ngày liền trước ngày hiệu lực mới. Các ca đã sinh trước đó không bị tự động thay đổi.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
              <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
                Quay lại
              </Button>
              <Button variant="primary" disabled={busy} onClick={() => void submitCreate()}>
                Xác nhận lưu
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {viewingTt ? (
        <Modal
          onClose={() => setViewingTt(null)}
          title={`Danh sách chuyến — Tuyến ${viewingTt.route_ref} (${viewingTt.direction === "OUT" ? "Chiều đi" : "Chiều về"})`}
        >
          {tripsLoading ? (
            <StateView kind="loading" />
          ) : tripsError ? (
            <StateView kind="error" message={tripsError} />
          ) : trips.length === 0 ? (
            <StateView kind="empty" message="Lịch chạy này chưa có chuyến nào." />
          ) : (
            <div style={{ maxHeight: 420, overflowY: "auto" }} className="tb-table-wrap">
              <table className="tb-table">
                <thead>
                  <tr>
                    <th>STT</th>
                    <th>Giờ xuất bến</th>
                    <th>Giờ tới dự kiến</th>
                  </tr>
                </thead>
                <tbody>
                  {trips.map((tr, idx) => (
                    <tr key={tr.id}>
                      <td className="tb-num">{idx + 1}</td>
                      <td className="tb-num"><strong>{tr.departure_time}</strong></td>
                      <td className="tb-num">{tr.arrival_time}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      ) : null}
    </section>
  );
}
