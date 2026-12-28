import React, { useCallback, useMemo, useState } from "react";
import type {
  PlannedTripItem,
  RouteSummary,
  TimetableCsvImportResult,
  TimetableItem,
} from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, Modal, PageHeader, paginate, Pagination, StateView, Tabs } from "../components";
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

const CSV_TEMPLATE = (validFrom: string, routeRef: string) =>
  [
    "route_ref,direction,day_type,mode,first_time,last_time,headway_min,peak_headway_min,peak_ranges,departure_times,duration_min,valid_from",
    `${routeRef},OUT,WEEKDAY,HEADWAY,05:30,20:30,20,15,06:30-08:30;16:30-18:30,,55,${validFrom}`,
    `${routeRef},BACK,WEEKDAY,LIST,,,,,,06:00;06:30;07:00;07:30;08:00,55,${validFrom}`,
  ].join("\n");

function modeLabel(mode: Mode): string {
  if (mode === "HEADWAY") return "Theo tần suất";
  return "Theo danh sách giờ xuất bến";
}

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
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [showNew, setShowNew] = useState(false);
  const [editingTt, setEditingTt] = useState<TimetableItem | null>(null);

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

  // Delete confirmation modal
  const [deletingTt, setDeletingTt] = useState<TimetableItem | null>(null);

  // CSV import modal
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [csvPreview, setCsvPreview] = useState<TimetableCsvImportResult | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);

  const ttRes = useResource<{ items: TimetableItem[] }>(
    useCallback(() => api.listTimetables({ day_type: dayType }), [api, dayType]),
  );
  const routesRes = useResource<{ items: RouteSummary[] }>(useCallback(() => api.listPublicRoutes(), [api]));

  const minValidFrom = tomorrowIsoLocal();
  const effectiveRouteId = routeId || routesRes.data?.items[0]?.id || "";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
  const items = (ttRes.data?.items ?? []).filter((t) => !t.valid_to || t.valid_to >= today);

  const routeGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map = new Map<string, { route_id: string; route_ref: string; route_name: string; rows: TimetableItem[] }>();
    for (const t of items) {
      if (q && !t.route_ref.toLowerCase().includes(q) && !t.route_name.toLowerCase().includes(q)) {
        continue;
      }
      let g = map.get(t.route_id);
      if (!g) {
        g = { route_id: t.route_id, route_ref: t.route_ref, route_name: t.route_name, rows: [] };
        map.set(t.route_id, g);
      }
      g.rows.push(t);
    }
    const groups = Array.from(map.values());
    for (const g of groups) {
      g.rows.sort((a, b) => (a.direction === b.direction ? a.valid_from.localeCompare(b.valid_from) : a.direction === "OUT" ? -1 : 1));
    }
    return groups;
  }, [items, search]);

  const ttPage = paginate(routeGroups, page, 15);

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

  function resetFormToNew() {
    setEditingTt(null);
    setDirection("OUT");
    setMode("HEADWAY");
    setFirstTime("05:30");
    setLastTime("20:30");
    setHeadwayMin("15");
    setUsePeak(false);
    setPeakHeadwayMin("10");
    setPeakAmStart("06:30");
    setPeakAmEnd("08:30");
    setPeakPmStart("16:30");
    setPeakPmEnd("18:30");
    setListText("05:30, 06:00, 06:30, 07:00");
    setDurationMin("");
    setValidFrom(tomorrowIsoLocal());
  }

  function startEdit(tt: TimetableItem) {
    setMsg(null);
    setEditingTt(tt);
    setRouteId(tt.route_id);
    setDirection(tt.direction);
    setDayType(tt.day_type);
    setMode(tt.mode);
    const rules = (tt.headway_rules ?? {}) as Record<string, unknown>;
    setDurationMin(rules.duration_min ? String(rules.duration_min) : "");
    setValidFrom(tt.valid_from);
    if (tt.mode === "HEADWAY") {
      setFirstTime(String(rules.first_time ?? "05:30"));
      setLastTime(String(rules.last_time ?? "20:30"));
      setHeadwayMin(String(rules.headway_min ?? "15"));
      const pr = Array.isArray(rules.peak_ranges) ? (rules.peak_ranges as string[][]) : [];
      if (rules.peak_headway_min || pr.length > 0) {
        setUsePeak(true);
        setPeakHeadwayMin(String(rules.peak_headway_min ?? rules.headway_min ?? "10"));
        setPeakAmStart(pr[0]?.[0] ?? "");
        setPeakAmEnd(pr[0]?.[1] ?? "");
        setPeakPmStart(pr[1]?.[0] ?? "");
        setPeakPmEnd(pr[1]?.[1] ?? "");
      } else {
        setUsePeak(false);
      }
    } else {
      const deps = Array.isArray(rules.departure_times) ? (rules.departure_times as string[]) : [];
      setListText(deps.join(", "));
    }
    setShowNew(true);
  }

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

  async function submitSave() {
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
        const rulesAndDeps =
          mode === "HEADWAY"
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
              };

        if (editingTt) {
          const updated = await api.updateTimetable(editingTt.id, {
            mode,
            ...rulesAndDeps,
            duration_min: durNum,
            valid_from: validFrom,
          });
          setConfirmOpen(false);
          setShowNew(false);
          setEditingTt(null);
          setMsg({
            tone: "ok",
            text: `Đã cập nhật lịch chạy (hiệu lực từ ${formatVnDate(updated.valid_from)}) với ${updated.trips_count} chuyến dự kiến.`,
          });
        } else {
          const created = await api.createTimetable({
            route_id: effectiveRouteId,
            direction,
            day_type: dayType,
            mode,
            ...rulesAndDeps,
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
        }
        await ttRes.reload();
      } catch (err) {
        setConfirmOpen(false);
        setMsg({ tone: "error", text: errorText(err, editingTt ? "Không thể cập nhật lịch chạy." : "Không thể tạo lịch chạy.") });
      }
    });
  }

  async function confirmDelete() {
    if (!deletingTt) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.deleteTimetable(deletingTt.id);
        setDeletingTt(null);
        setMsg({ tone: "ok", text: "Đã xóa lịch chạy chưa có hiệu lực." });
        await ttRes.reload();
      } catch (err) {
        setDeletingTt(null);
        setMsg({ tone: "error", text: errorText(err, "Không thể xóa lịch chạy.") });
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

  function downloadCsvTemplate() {
    const sampleRef = routesRes.data?.items[0]?.ref ?? "150";
    const content = CSV_TEMPLATE(minValidFrom, sampleRef);
    const blob = new Blob([`\uFEFF${content}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mau-lich-chay.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCsvFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setCsvPreview(null);
    setCsvError(null);
  }

  async function runCsvPreview() {
    setCsvError(null);
    setCsvPreview(null);
    if (!csvText.trim()) {
      setCsvError("Vui lòng chọn tệp CSV hoặc dán nội dung CSV.");
      return;
    }
    await run(async () => {
      try {
        const res = await api.importTimetablesCsv(csvText, true);
        setCsvPreview(res);
      } catch (err) {
        setCsvError(errorText(err, "Không kiểm tra được tệp CSV."));
      }
    });
  }

  async function runCsvImport() {
    if (!csvPreview || csvPreview.error_count > 0 || csvPreview.valid_count === 0) return;
    setCsvError(null);
    setMsg(null);
    setAffectedDates([]);
    await run(async () => {
      try {
        const res = await api.importTimetablesCsv(csvText, false);
        setCsvOpen(false);
        setCsvPreview(null);
        setCsvText("");
        setMsg({
          tone: "ok",
          text: `Đã nhập thành công ${res.created_count} lịch chạy từ CSV.`,
        });
        if (res.affected_shift_dates && res.affected_shift_dates.length > 0) {
          setAffectedDates(res.affected_shift_dates);
        }
        await ttRes.reload();
      } catch (err) {
        setCsvError(errorText(err, "Không thể nhập lịch chạy từ CSV."));
      }
    });
  }

  const selectedRoute = (routesRes.data?.items ?? []).find((r) => r.id === effectiveRouteId);
  const diffTrips = currentForSelection ? preview.times.length - currentForSelection.trips_count : null;

  return (
    <section className="tb-page" aria-labelledby="tt-page-title">
      <PageHeader id="tt-page-title" title="Lịch chạy tuyến" subtitle="Thiết lập khung giờ và tần suất xuất bến theo loại ngày">
        <div style={{ display: "flex", gap: 8 }}>
          <Button
            variant="secondary"
            onClick={() => {
              setCsvOpen(true);
              setCsvError(null);
              setCsvPreview(null);
            }}
          >
            Nhập CSV
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              if (showNew) {
                setShowNew(false);
                setEditingTt(null);
              } else {
                resetFormToNew();
                setShowNew(true);
              }
              setMsg(null);
            }}
          >
            {showNew ? "Đóng biểu mẫu" : "Thêm lịch chạy"}
          </Button>
        </div>
      </PageHeader>

      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", marginBottom: 16 }}>
        <Tabs items={DAY_TABS} value={dayType} onChange={(v) => { setDayType(v); setPage(1); setMsg(null); }} label="Loại ngày lịch chạy" />
        <label style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 240, maxWidth: 360, flex: "1 1 240px" }}>
          <span className="tb-sr-only">Tìm tuyến theo số hoặc tên</span>
          <input
            type="search"
            className="tb-input"
            placeholder="Tìm số tuyến hoặc tên tuyến..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </label>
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
          {editingTt ? (
            <div style={{ marginBottom: 8 }}>
              <AlertBanner tone="info">
                Đang sửa lịch chạy chưa có hiệu lực: <strong>Tuyến {editingTt.route_ref}</strong> ({editingTt.direction === "OUT" ? "Chiều đi" : "Chiều về"} · {DAY_TABS.find((d) => d.value === editingTt.day_type)?.label}).
              </AlertBanner>
            </div>
          ) : null}
          <div className="tb-form-grid-3">
            <FormField id="tt-r" label="Tuyến">
              <select
                id="tt-r"
                className="tb-input"
                value={effectiveRouteId}
                disabled={Boolean(editingTt)}
                onChange={(e) => setRouteId(e.target.value)}
              >
                {(routesRes.data?.items ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    Tuyến {r.ref} — {r.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="tt-dir" label="Chiều">
              <select
                id="tt-dir"
                className="tb-input"
                value={direction}
                disabled={Boolean(editingTt)}
                onChange={(e) => setDirection(e.target.value as "OUT" | "BACK")}
              >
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
                  {currentForSelection && !editingTt ? (
                    <span>
                      {" "}
                      (bản đang có: <strong className="tb-num">{currentForSelection.trips_count}</strong> chuyến
                      {diffTrips !== null && diffTrips !== 0 ? `, chênh ${diffTrips > 0 ? `+${diffTrips}` : diffTrips}` : ", giữ nguyên số chuyến"})
                    </span>
                  ) : null}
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
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setShowNew(false);
                setEditingTt(null);
              }}
            >
              Hủy
            </Button>
            <Button type="submit" variant="primary" disabled={busy || Boolean(formError)}>
              {editingTt ? "Xem lại & cập nhật" : "Xem lại & lưu lịch chạy"}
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
      ) : routeGroups.length === 0 ? (
        <StateView kind="empty" message="Không tìm thấy tuyến phù hợp." />
      ) : (
        <>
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
                  <th>Trạng thái</th>
                  <th style={{ textAlign: "right" }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {ttPage.pageItems.map((group) =>
                  group.rows.map((t, idx) => {
                    const dur = Number((t.headway_rules as { duration_min?: number } | null)?.duration_min ?? 0);
                    const isFuture = t.valid_from > today;
                    return (
                      <tr key={t.id}>
                        {idx === 0 ? (
                          <td rowSpan={group.rows.length} style={{ verticalAlign: "top" }}>
                            <strong>Tuyến {group.route_ref}</strong>
                            <div className="tb-muted" style={{ fontSize: 13 }}>{group.route_name}</div>
                          </td>
                        ) : null}
                        <td>
                          <Badge tone="trung-tinh">{t.direction === "OUT" ? "Chiều đi" : "Chiều về"}</Badge>
                        </td>
                        <td>{modeLabel(t.mode)}</td>
                        <td className="tb-num">{dur > 0 ? `${dur} phút` : "—"}</td>
                        <td className="tb-num">{t.trips_count}</td>
                        <td className="tb-num">{formatVnDate(t.valid_from)}</td>
                        <td>
                          {isFuture ? (
                            <Badge tone="cho">Sắp hiệu lực</Badge>
                          ) : (
                            <Badge tone="tot">Đang hiệu lực</Badge>
                          )}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div style={{ display: "inline-flex", gap: 6 }}>
                            <Button size="table" variant="secondary" onClick={() => void openTrips(t)}>
                              Xem chuyến
                            </Button>
                            {isFuture ? (
                              <>
                                <Button size="table" variant="secondary" onClick={() => startEdit(t)}>
                                  Sửa
                                </Button>
                                <Button size="table" variant="danger" onClick={() => setDeletingTt(t)}>
                                  Xóa
                                </Button>
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            page={ttPage.currentPage}
            totalItems={routeGroups.length}
            pageSize={15}
            onPageChange={setPage}
            label="Phân trang lịch chạy theo tuyến"
          />
        </>
      )}

      {confirmOpen ? (
        <Modal
          onClose={() => setConfirmOpen(false)}
          busy={busy}
          title={editingTt ? "Xác nhận cập nhật lịch chạy" : "Xác nhận lưu lịch chạy mới"}
        >
          <div style={{ display: "grid", gap: 10, fontSize: 14 }}>
            <div>
              Tuyến: <strong>{selectedRoute ? `Tuyến ${selectedRoute.ref} — ${selectedRoute.name}` : effectiveRouteId}</strong> (
              {direction === "OUT" ? "Chiều đi" : "Chiều về"} · {DAY_TABS.find((d) => d.value === dayType)?.label})
            </div>
            <div>
              Hiệu lực từ: <strong>{formatVnDate(validFrom)}</strong> · Thời gian chạy: <strong>{durNum} phút/chuyến</strong>
            </div>
            <div>
              Chế độ: <strong>{modeLabel(mode)}</strong> · Số chuyến: <strong>{preview.times.length}</strong> chuyến
            </div>
            {editingTt ? (
              <p className="tb-muted" style={{ margin: 0 }}>
                Hệ thống sẽ cập nhật lại toàn bộ chuyến dự kiến của lịch chưa có hiệu lực này.
              </p>
            ) : (
              <p className="tb-muted" style={{ margin: 0 }}>
                Bản lịch cũ sẽ tự đóng vào ngày liền trước ngày hiệu lực mới. Các ca đã sinh trước đó không bị tự động thay đổi.
              </p>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
              <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
                Quay lại
              </Button>
              <Button variant="primary" disabled={busy} onClick={() => void submitSave()}>
                {editingTt ? "Xác nhận cập nhật" : "Xác nhận lưu"}
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {deletingTt ? (
        <Modal onClose={() => setDeletingTt(null)} busy={busy} title="Xác nhận xóa lịch chạy">
          <div style={{ display: "grid", gap: 12, fontSize: 14 }}>
            <div>
              Bạn có chắc muốn xóa lịch chạy <strong>Tuyến {deletingTt.route_ref}</strong> (
              {deletingTt.direction === "OUT" ? "Chiều đi" : "Chiều về"} · {DAY_TABS.find((d) => d.value === deletingTt.day_type)?.label} · hiệu lực từ{" "}
              <strong>{formatVnDate(deletingTt.valid_from)}</strong>)?
            </div>
            <p className="tb-muted" style={{ margin: 0 }}>
              Phiên bản liền trước (nếu có) sẽ được mở lại hiệu lực. Thao tác này chỉ áp dụng cho lịch chưa có hiệu lực và chưa sinh ca.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <Button variant="secondary" onClick={() => setDeletingTt(null)}>
                Hủy
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => void confirmDelete()}>
                Xóa lịch chạy
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      {csvOpen ? (
        <Modal onClose={() => setCsvOpen(false)} busy={busy} title="Nhập lịch chạy từ tệp CSV">
          <div style={{ display: "grid", gap: 12, fontSize: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <input type="file" accept=".csv,text/csv" onChange={(e) => void handleCsvFile(e)} />
              <Button variant="secondary" size="table" onClick={downloadCsvTemplate}>
                Tải file mẫu CSV
              </Button>
            </div>
            <FormField
              id="tt-csv"
              label="Nội dung CSV (cột: route_ref, direction, day_type, mode, first_time, last_time, headway_min, peak_headway_min, peak_ranges, departure_times, duration_min, valid_from)"
            >
              <textarea
                id="tt-csv"
                className="tb-input"
                rows={6}
                value={csvText}
                onChange={(e) => {
                  setCsvText(e.target.value);
                  setCsvPreview(null);
                  setCsvError(null);
                }}
                placeholder="Dán nội dung CSV hoặc chọn tệp ở trên..."
              />
            </FormField>

            {csvError ? <AlertBanner tone="error">{csvError}</AlertBanner> : null}

            {csvPreview ? (
              <div style={{ display: "grid", gap: 8 }}>
                <AlertBanner tone={csvPreview.error_count > 0 ? "error" : "ok"}>
                  Tổng <strong>{csvPreview.total}</strong> dòng · Hợp lệ: <strong>{csvPreview.valid_count}</strong> · Lỗi:{" "}
                  <strong>{csvPreview.error_count}</strong>
                </AlertBanner>
                <div style={{ maxHeight: 280, overflowY: "auto" }} className="tb-table-wrap">
                  <table className="tb-table">
                    <thead>
                      <tr>
                        <th>Dòng</th>
                        <th>Tuyến</th>
                        <th>Chiều</th>
                        <th>Loại ngày</th>
                        <th>Chế độ</th>
                        <th>Hiệu lực</th>
                        <th>Chuyến</th>
                        <th>Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody>
                      {csvPreview.items.map((r) => (
                        <tr key={r.row}>
                          <td className="tb-num">{r.row}</td>
                          <td>{r.route_ref}</td>
                          <td>{r.direction}</td>
                          <td>{r.day_type}</td>
                          <td>{r.mode}</td>
                          <td className="tb-num">{r.valid_from}</td>
                          <td className="tb-num">{r.ok ? r.trips_count : "—"}</td>
                          <td>
                            {r.ok ? (
                              <Badge tone="tot">Hợp lệ</Badge>
                            ) : (
                              <span style={{ color: "var(--mau-tu-choi)" }}>
                                <Badge tone="xau">Lỗi</Badge> {r.error_message}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <Button variant="secondary" onClick={() => setCsvOpen(false)}>
                Đóng
              </Button>
              <Button variant="secondary" disabled={busy || !csvText.trim()} onClick={() => void runCsvPreview()}>
                Xem trước &amp; kiểm tra
              </Button>
              <Button
                variant="primary"
                disabled={busy || !csvPreview || csvPreview.error_count > 0 || csvPreview.valid_count === 0}
                onClick={() => void runCsvImport()}
              >
                Nhập vào hệ thống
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
