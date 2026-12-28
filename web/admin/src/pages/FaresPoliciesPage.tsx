import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { ChangeRequestMeta } from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  FormField,
  Modal,
  MoneyInput,
  PageHeader,
  StateView,
  Tabs,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatVnDate } from "../features/format";
import { useResource } from "../features/list/useResource";
import { groupPolicies, passName, POLICIES, policyName, policyText } from "../features/policies";
import { FareGroupVersionsModal } from "../features/qaReportModals";

type EditorTab = "FARE" | "STOP_BANDS" | "TIME_BANDS" | "POLICY" | "CAP" | "PASS";

const TABS: Array<{ value: EditorTab; label: string }> = [
  { value: "FARE", label: "Giá vé lượt" },
  { value: "STOP_BANDS", label: "Bậc theo trạm" },
  { value: "TIME_BANDS", label: "Khung giờ giảm" },
  { value: "POLICY", label: "Chính sách" },
  { value: "CAP", label: "Trần ngày, tuần" },
  { value: "PASS", label: "Giá vé kỳ" },
];

type BandDraft = { from: string; to: string; fare: string };
type TimeBandDraft = { start: string; end: string; pct: string };

/** Ô giá trị mới theo đúng kiểu của tham số: tiền, bật/tắt, lựa chọn hay số. */
function PolicyValue({
  id,
  name,
  value,
  current,
  onChange,
}: {
  id: string;
  name: string;
  value: string;
  current: string;
  onChange: (v: string) => void;
}) {
  const p = POLICIES[name];
  if (p?.kind === "money") {
    return <MoneyInput id={id} className="tb-input" value={value} placeholder={current} onChange={onChange} />;
  }
  if (p?.kind === "bool" || p?.kind === "choice") {
    const choices = p.choices ?? [
      { value: "true", label: "Bật" },
      { value: "false", label: "Tắt" },
    ];
    return (
      <select id={id} className="tb-input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Giữ nguyên ({policyText(name, current)})</option>
        {choices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <input
      id={id}
      className="tb-input"
      inputMode="decimal"
      value={value}
      placeholder={current}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function nextMondayIso(baseIso: string): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  const diff = (8 - d.getUTCDay()) % 7 || 7;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().slice(0, 10);
}

function parseClockMin(v: string): number | null {
  const m = v.trim().match(/^(\d{2}):(\d{2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function validateStopBands(drafts: BandDraft[]): {
  parsed: Array<{ from_stops: number; to_stops: number | null; fare: number }>;
  error: string | null;
} {
  if (drafts.length === 0) return { parsed: [], error: "Phải có ít nhất một bậc số trạm." };
  const rows: Array<{ from_stops: number; to_stops: number | null; fare: number }> = [];
  for (let i = 0; i < drafts.length; i += 1) {
    const b = drafts[i];
    const lo = Number(b.from);
    const hi = b.to.trim() === "" ? null : Number(b.to);
    const fare = Number(b.fare);
    if (!b.from.trim() || !Number.isInteger(lo) || lo < 1) {
      return { parsed: [], error: `Bậc ${i + 1}: "Từ trạm" phải là số nguyên từ 1 trở lên.` };
    }
    if (hi !== null && (!Number.isInteger(hi) || hi < lo)) {
      return { parsed: [], error: `Bậc ${i + 1}: "Đến trạm" phải lớn hơn hoặc bằng "Từ trạm".` };
    }
    if (!b.fare.trim() || !Number.isInteger(fare) || fare < 0) {
      return { parsed: [], error: `Bậc ${i + 1}: nhập giá vé hợp lệ.` };
    }
    rows.push({ from_stops: lo, to_stops: hi, fare });
  }
  const sorted = [...rows].sort((a, b) => a.from_stops - b.from_stops);
  if (sorted[0].from_stops !== 1) {
    return { parsed: [], error: "Bậc đầu tiên phải bắt đầu từ trạm 1." };
  }
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (prev.to_stops === null || cur.from_stops <= prev.to_stops) {
      return { parsed: [], error: "Các bậc số trạm không được chồng nhau." };
    }
    if (cur.from_stops !== prev.to_stops + 1) {
      return { parsed: [], error: "Các bậc số trạm phải nối tiếp nhau, không được hở khoảng." };
    }
  }
  if (sorted[sorted.length - 1].to_stops !== null) {
    return { parsed: [], error: "Bậc cuối cùng phải để trống 'Đến trạm' (áp dụng cho mọi số trạm trở lên)." };
  }
  return { parsed: sorted, error: null };
}

function validateTimeBands(drafts: TimeBandDraft[]): {
  parsed: Array<{ start_time: string; end_time: string; discount_percent: number }>;
  error: string | null;
} {
  const rows: Array<{ start_time: string; end_time: string; discount_percent: number; sMin: number; eMin: number }> = [];
  for (let i = 0; i < drafts.length; i += 1) {
    const t = drafts[i];
    const sMin = parseClockMin(t.start);
    const eMin = parseClockMin(t.end);
    const pct = Number(t.pct);
    if (sMin === null || eMin === null) {
      return { parsed: [], error: `Khung ${i + 1}: giờ phải có dạng HH:MM (ví dụ 09:00).` };
    }
    if (eMin <= sMin) {
      return { parsed: [], error: `Khung ${i + 1}: giờ kết thúc phải sau giờ bắt đầu.` };
    }
    if (!t.pct.trim() || !Number.isInteger(pct) || pct < 0 || pct > 100) {
      return { parsed: [], error: `Khung ${i + 1}: phần trăm giảm phải từ 0 đến 100.` };
    }
    rows.push({ start_time: t.start.trim(), end_time: t.end.trim(), discount_percent: pct, sMin, eMin });
  }
  rows.sort((a, b) => a.sMin - b.sMin);
  for (let i = 1; i < rows.length; i += 1) {
    if (rows[i].sMin < rows[i - 1].eMin) {
      return { parsed: [], error: "Các khung giờ giảm giá không được chồng nhau." };
    }
  }
  return {
    parsed: rows.map(({ start_time, end_time, discount_percent }) => ({ start_time, end_time, discount_percent })),
    error: null,
  };
}

function fmtBands(bands: Array<{ from_stops: number; to_stops: number | null; fare: number }>): string {
  if (bands.length === 0) return "Chưa thiết lập";
  return bands
    .map((b) => `${b.from_stops}${b.to_stops ? `–${b.to_stops}` : "+"} trạm: ${b.fare.toLocaleString("vi-VN")}đ`)
    .join(" · ");
}

function fmtTimeBands(bands: Array<{ start_time: string; end_time: string; discount_percent: number }>): string {
  if (bands.length === 0) return "Không có khung giảm giá";
  return bands.map((b) => `${b.start_time}–${b.end_time}: -${b.discount_percent}%`).join(" · ");
}

export function FaresPoliciesPage() {
  const { api } = useAuth();
  const [tab, setTab] = useState<EditorTab>("FARE");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [versionsTarget, setVersionsTarget] = useState<{ id: string; name: string } | null>(null);
  const { busy, run } = useAsyncAction();

  const metaRes = useResource<ChangeRequestMeta>(useCallback(() => api.getChangeRequestMeta(), [api]));

  // Common compose fields
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [decisionNo, setDecisionNo] = useState("");
  const [reason, setReason] = useState("");

  // Giá vé lượt
  const [fareValue, setFareValue] = useState("");
  const [groupId, setGroupId] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newBands, setNewBands] = useState<BandDraft[]>([]);

  // Bậc theo số trạm
  const [bandGroupId, setBandGroupId] = useState("");
  const [stopBands, setStopBands] = useState<BandDraft[]>([]);
  const [stopBandsSyncedFor, setStopBandsSyncedFor] = useState<string>("");

  // Khung giờ giảm giá
  const [timeBands, setTimeBands] = useState<TimeBandDraft[]>([]);
  const [timeBandsInit, setTimeBandsInit] = useState(false);

  // Chính sách & Trần & Vé kỳ
  const [policyKey, setPolicyKey] = useState("STUDENT_PERCENT");
  const [policyValue, setPolicyValue] = useState("");
  const [capKey, setCapKey] = useState("CAP_DAY_RIDES");
  const [capValue, setCapValue] = useState("");
  const [passKind, setPassKind] = useState<"DAY" | "WEEK" | "MONTH_ROUTE" | "MONTH_ALL">("MONTH_ALL");
  const [passPrice, setPassPrice] = useState("");

  const meta = metaRes.data;
  const fg = meta ? meta.fare_groups.find((g) => g.id === groupId) ?? meta.fare_groups[0] : undefined;
  const bandFg = meta ? meta.fare_groups.find((g) => g.id === bandGroupId) ?? meta.fare_groups[0] : undefined;

  useEffect(() => {
    if (!bandFg || stopBandsSyncedFor === bandFg.id) return;
    setStopBands(
      bandFg.stop_bands.length > 0
        ? bandFg.stop_bands.map((b) => ({
            from: String(b.from_stops),
            to: b.to_stops === null ? "" : String(b.to_stops),
            fare: String(b.fare),
          }))
        : [{ from: "1", to: "", fare: String(bandFg.base_fare) }],
    );
    setStopBandsSyncedFor(bandFg.id);
  }, [bandFg, stopBandsSyncedFor]);

  useEffect(() => {
    if (!meta || timeBandsInit) return;
    setTimeBands(
      meta.time_bands.map((b) => ({
        start: b.start_time,
        end: b.end_time,
        pct: String(b.discount_percent),
      })),
    );
    setTimeBandsInit(true);
  }, [meta, timeBandsInit]);

  const stopBandCheck = useMemo(() => validateStopBands(stopBands), [stopBands]);
  const newBandCheck = useMemo(
    () => (newBands.length > 0 ? validateStopBands(newBands) : { parsed: [], error: null }),
    [newBands],
  );
  const timeBandCheck = useMemo(() => validateTimeBands(timeBands), [timeBands]);

  if (metaRes.loading && !metaRes.data) return <StateView kind="loading" />;
  if (metaRes.error || !meta) {
    return (
      <section className="tb-page">
        <StateView kind="error" message={errorText(metaRes.error, "Không tải được cấu hình giá.")} />
      </section>
    );
  }

  const policyMap = Object.fromEntries(meta.policies.map((p) => [p.key, p.value]));
  const defaultEff =
    effectiveFrom || (tab === "CAP" && capKey.includes("WEEK") ? nextMondayIso(meta.today) : addDaysIso(meta.today, 7));

  const foundPass = meta.pass_prices.find((p) => p.kind === passKind);

  // Tính so sánh Trước / Sau và kiểm tra đã có thay đổi hay chưa
  let beforeSummary = "";
  let afterSummary = "";
  let hasChanges = false;
  let validationErr: string | null = null;

  if (tab === "FARE" && adding) {
    beforeSummary = "Chưa có nhóm này";
    afterSummary = newName.trim()
      ? `${newName.trim()} — ${Number(fareValue || 0).toLocaleString("vi-VN")}đ`
      : "Chưa nhập đủ thông tin";
    hasChanges = Boolean(newName.trim() && fareValue.trim());
    if (!newName.trim() || !fareValue.trim()) {
      validationErr = "Nhập tên nhóm và giá vé lượt.";
    } else if (newBandCheck.error) {
      validationErr = newBandCheck.error;
    }
  } else if (tab === "FARE" && fg) {
    const newNum = fareValue.trim() ? Number(fareValue) : fg.base_fare;
    beforeSummary = `${fg.name}: ${fg.base_fare.toLocaleString("vi-VN")}đ`;
    afterSummary = `${fg.name}: ${newNum.toLocaleString("vi-VN")}đ`;
    hasChanges = fareValue.trim() !== "" && Number.isFinite(newNum) && newNum !== fg.base_fare;
  } else if (tab === "STOP_BANDS" && bandFg) {
    beforeSummary = fmtBands(bandFg.stop_bands);
    afterSummary = stopBandCheck.error ? "Chưa hợp lệ" : fmtBands(stopBandCheck.parsed);
    validationErr = stopBandCheck.error;
    hasChanges =
      !stopBandCheck.error &&
      JSON.stringify(stopBandCheck.parsed) !== JSON.stringify(bandFg.stop_bands);
  } else if (tab === "TIME_BANDS") {
    beforeSummary = fmtTimeBands(meta.time_bands);
    afterSummary = timeBandCheck.error ? "Chưa hợp lệ" : fmtTimeBands(timeBandCheck.parsed);
    validationErr = timeBandCheck.error;
    hasChanges =
      !timeBandCheck.error &&
      JSON.stringify(timeBandCheck.parsed) !== JSON.stringify(meta.time_bands);
  } else if (tab === "POLICY") {
    const cur = policyMap[policyKey] ?? "";
    const nxt = policyValue.trim() || cur;
    beforeSummary = `${policyName(policyKey)}: ${policyText(policyKey, cur)}`;
    afterSummary = `${policyName(policyKey)}: ${policyText(policyKey, nxt)}`;
    hasChanges = policyValue.trim() !== "" && policyValue.trim() !== cur;
  } else if (tab === "CAP") {
    const cur = policyMap[capKey] ?? "";
    const nxt = capValue.trim() || cur;
    beforeSummary = `${policyName(capKey)}: ${policyText(capKey, cur)}`;
    afterSummary = `${policyName(capKey)}: ${policyText(capKey, nxt)}`;
    hasChanges = capValue.trim() !== "" && capValue.trim() !== cur;
  } else if (tab === "PASS") {
    const cur = foundPass?.price ?? 0;
    const nxt = passPrice.trim() ? Number(passPrice) : cur;
    beforeSummary = `${passName(passKind)}: ${cur.toLocaleString("vi-VN")}đ`;
    afterSummary = `${passName(passKind)}: ${nxt.toLocaleString("vi-VN")}đ`;
    hasChanges = passPrice.trim() !== "" && Number.isFinite(nxt) && nxt !== cur;
  }

  function setNewBandField(index: number, field: keyof BandDraft, value: string) {
    setNewBands((list) => list.map((b, i) => (i === index ? { ...b, [field]: value } : b)));
  }

  function setStopBandField(index: number, field: keyof BandDraft, value: string) {
    setStopBands((list) => list.map((b, i) => (i === index ? { ...b, [field]: value } : b)));
  }

  function setTimeBandField(index: number, field: keyof TimeBandDraft, value: string) {
    setTimeBands((list) => list.map((b, i) => (i === index ? { ...b, [field]: value } : b)));
  }

  async function saveOrSubmit(submit: boolean) {
    setMsg(null);
    if (!hasChanges) {
      setMsg({ tone: "error", text: "Giá trị chưa thay đổi so với cấu hình đang chạy." });
      return;
    }
    if (validationErr) {
      setMsg({ tone: "error", text: validationErr });
      return;
    }
    await run(async () => {
      try {
        if (tab === "FARE" && adding) {
          const name = newName.trim();
          await api.createChangeRequest({
            kind: "FARE",
            target_key: `fare_group:new:${Date.now().toString(36)}`,
            after: {
              name,
              base_fare: Number(fareValue),
              ...(newBandCheck.parsed.length ? { bands: newBandCheck.parsed } : {}),
              subsidized: true,
            },
            reason: reason.trim() || `Thêm nhóm giá ${name}`,
            decision_no: decisionNo.trim() || null,
            effective_from: defaultEff,
            submit,
          });
          setAdding(false);
          setNewName("");
          setNewBands([]);
          setFareValue("");
        } else if (tab === "FARE" && fg) {
          await api.createChangeRequest({
            kind: "FARE",
            target_key: `fare_group:${fg.id}`,
            after: { fare_group_id: fg.id, name: fg.name, base_fare: Number(fareValue), subsidized: true },
            reason: reason.trim() || `Điều chỉnh giá nhóm ${fg.name}`,
            decision_no: decisionNo.trim() || null,
            effective_from: defaultEff,
            submit,
          });
          setFareValue("");
        } else if (tab === "STOP_BANDS" && bandFg) {
          await api.createChangeRequest({
            kind: "FARE",
            target_key: `fare_stop_bands:${bandFg.id}`,
            after: { bands: stopBandCheck.parsed, subsidized: true },
            reason: reason.trim() || `Điều chỉnh bậc giá theo trạm của nhóm ${bandFg.name}`,
            decision_no: decisionNo.trim() || null,
            effective_from: defaultEff,
            submit,
          });
        } else if (tab === "TIME_BANDS") {
          await api.createChangeRequest({
            kind: "FARE",
            target_key: "time_bands",
            after: { time_bands: timeBandCheck.parsed },
            reason: reason.trim() || "Điều chỉnh khung giờ giảm giá",
            decision_no: decisionNo.trim() || null,
            effective_from: defaultEff,
            submit,
          });
        } else if (tab === "POLICY") {
          await api.createChangeRequest({
            kind: "POLICY",
            target_key: `policy:${policyKey}`,
            after: { key: policyKey, value: policyValue.trim() },
            reason: reason.trim() || `Cập nhật: ${policyName(policyKey)}`,
            effective_from: defaultEff,
            submit,
          });
          setPolicyValue("");
        } else if (tab === "CAP") {
          await api.createChangeRequest({
            kind: "POLICY",
            target_key: `policy:${capKey}`,
            after: { key: capKey, value: capValue.trim() },
            reason: reason.trim() || `Cập nhật: ${policyName(capKey)}`,
            effective_from: defaultEff,
            submit,
          });
          setCapValue("");
        } else {
          const fgPart = foundPass?.fare_group_id ?? "ALL";
          await api.createChangeRequest({
            kind: "FARE",
            target_key: `pass_price:${passKind}:${fgPart}`,
            after: { kind: passKind, fare_group_id: foundPass?.fare_group_id ?? null, price: Number(passPrice), subsidized: true },
            reason: reason.trim() || `Điều chỉnh giá ${passName(passKind)}`,
            decision_no: decisionNo.trim() || null,
            effective_from: defaultEff,
            submit,
          });
          setPassPrice("");
        }
        setConfirmOpen(false);
        setMsg({
          tone: "ok",
          text: submit
            ? "Đã gửi yêu cầu thay đổi chờ Admin duyệt. Theo dõi tiến độ tại mục Yêu cầu đã gửi."
            : "Đã lưu bản nháp. Xem hoặc gửi duyệt tại mục Yêu cầu đã gửi.",
        });
        setReason("");
      } catch (err) {
        setConfirmOpen(false);
        setMsg({ tone: "error", text: errorText(err, "Không thể gửi yêu cầu.") });
      }
    });
  }

  return (
    <section className="tb-page" aria-labelledby="fares-page-title">
      <PageHeader id="fares-page-title" title="Giá và chính sách" subtitle="Mọi thay đổi đều phải qua Admin duyệt trước ngày hiệu lực">
        <Tabs
          label="Loại cấu hình"
          items={TABS}
          value={tab}
          onChange={(v) => {
            setTab(v);
            setMsg(null);
          }}
        />
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      <div className="tb-split-2" style={{ marginBottom: 28, alignItems: "start" }}>
        <div style={{ background: "var(--mau-trang-nga)", borderRadius: 20, padding: 24, border: "1px solid var(--mau-duong-ke)" }}>
          {tab === "FARE" && adding ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Thêm nhóm giá</h3>
              <p className="tb-muted">Nhóm chỉ được tạo sau khi Admin duyệt. Khi đó vào màn Tuyến để chuyển tuyến sang nhóm này.</p>
              <FormField id="fg-new-name" label="Tên nhóm">
                <input id="fg-new-name" className="tb-input" maxLength={100} value={newName} placeholder="VD: Ngoại thành" onChange={(e) => setNewName(e.target.value)} />
              </FormField>
              <FormField id="fg-new-fare" label="Giá vé lượt (đồng)">
                <MoneyInput id="fg-new-fare" className="tb-input" value={fareValue} onChange={setFareValue} />
              </FormField>
              <p className="tb-muted">Bậc giá theo số trạm (không bắt buộc). Phải nối tiếp từ trạm 1 và bậc cuối để trống "Đến trạm".</p>
              {newBands.map((b, i) => (
                <div key={i} className="tb-form-grid-4" style={{ alignItems: "end" }}>
                  <FormField id={`fg-from-${i}`} label="Từ trạm">
                    <input id={`fg-from-${i}`} type="number" min={1} className="tb-input" value={b.from} onChange={(e) => setNewBandField(i, "from", e.target.value)} />
                  </FormField>
                  <FormField id={`fg-to-${i}`} label="Đến trạm">
                    <input id={`fg-to-${i}`} type="number" min={1} className="tb-input" value={b.to} placeholder="Trở lên" onChange={(e) => setNewBandField(i, "to", e.target.value)} />
                  </FormField>
                  <FormField id={`fg-bfare-${i}`} label="Giá (đồng)">
                    <MoneyInput id={`fg-bfare-${i}`} className="tb-input" value={b.fare} onChange={(v) => setNewBandField(i, "fare", v)} />
                  </FormField>
                  <Button variant="secondary" size="table" onClick={() => setNewBands((list) => list.filter((_, j) => j !== i))}>
                    Bỏ
                  </Button>
                </div>
              ))}
              {newBandCheck.error ? <p style={{ color: "var(--mau-tu-choi)", margin: 0 }}>{newBandCheck.error}</p> : null}
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                <Button variant="secondary" size="table" onClick={() => setNewBands((list) => [...list, { from: "", to: "", fare: "" }])}>
                  Thêm bậc
                </Button>
                <Button variant="secondary" size="table" onClick={() => { setAdding(false); setFareValue(""); setMsg(null); }}>
                  Quay lại đổi giá
                </Button>
              </div>
            </div>
          ) : null}

          {tab === "FARE" && !adding && fg ? (
            <div style={{ display: "grid", gap: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <h3>Giá vé lượt</h3>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Button variant="secondary" size="table" onClick={() => setVersionsTarget({ id: fg.id, name: fg.name })}>
                    Lịch sử phiên bản
                  </Button>
                  <Button variant="secondary" size="table" onClick={() => { setAdding(true); setFareValue(""); setMsg(null); }}>
                    Thêm nhóm giá
                  </Button>
                </div>
              </div>
              <FormField id="fg-group" label="Nhóm giá (các tuyến cùng một mức giá)">
                <select id="fg-group" className="tb-input" value={fg.id} onChange={(e) => { setGroupId(e.target.value); setFareValue(""); }}>
                  {meta.fare_groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.base_fare.toLocaleString("vi-VN")}đ)
                    </option>
                  ))}
                </select>
              </FormField>
              <p className="tb-muted">
                {fg.valid_from && fg.valid_from > meta.today ? "Sắp áp dụng" : "Đang chạy"}: {fg.base_fare.toLocaleString("vi-VN")}đ (từ{" "}
                {fg.valid_from ? formatVnDate(fg.valid_from) : "—"})
              </p>
              <FormField id="fg-fare" label="Giá cơ bản mới (đồng)">
                <MoneyInput id="fg-fare" className="tb-input" value={fareValue} placeholder={String(fg.base_fare)} onChange={setFareValue} />
              </FormField>
            </div>
          ) : null}

          {tab === "STOP_BANDS" && bandFg ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Bậc giá theo số trạm</h3>
              <p className="tb-muted">Áp dụng cho các tuyến tính giá theo số trạm. Các bậc phải nối tiếp từ trạm 1, không chồng, bậc cuối để trống "Đến trạm".</p>
              <FormField id="sb-group" label="Nhóm giá">
                <select
                  id="sb-group"
                  className="tb-input"
                  value={bandFg.id}
                  onChange={(e) => {
                    setBandGroupId(e.target.value);
                    setStopBandsSyncedFor("");
                  }}
                >
                  {meta.fare_groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </FormField>
              {stopBands.map((b, i) => (
                <div key={i} className="tb-form-grid-4" style={{ alignItems: "end" }}>
                  <FormField id={`sb-from-${i}`} label="Từ trạm">
                    <input id={`sb-from-${i}`} type="number" min={1} className="tb-input" value={b.from} onChange={(e) => setStopBandField(i, "from", e.target.value)} />
                  </FormField>
                  <FormField id={`sb-to-${i}`} label="Đến trạm">
                    <input id={`sb-to-${i}`} type="number" min={1} className="tb-input" value={b.to} placeholder="Trở lên" onChange={(e) => setStopBandField(i, "to", e.target.value)} />
                  </FormField>
                  <FormField id={`sb-fare-${i}`} label="Giá (đồng)">
                    <MoneyInput id={`sb-fare-${i}`} className="tb-input" value={b.fare} onChange={(v) => setStopBandField(i, "fare", v)} />
                  </FormField>
                  <Button
                    variant="secondary"
                    size="table"
                    disabled={stopBands.length <= 1}
                    onClick={() => setStopBands((list) => list.filter((_, j) => j !== i))}
                  >
                    Bỏ
                  </Button>
                </div>
              ))}
              {stopBandCheck.error ? <p style={{ color: "var(--mau-tu-choi)", margin: 0 }}>{stopBandCheck.error}</p> : null}
              <div>
                <Button
                  variant="secondary"
                  size="table"
                  onClick={() =>
                    setStopBands((list) => {
                      const prevTo = Number(list[list.length - 1]?.to || 0);
                      return [...list, { from: prevTo > 0 ? String(prevTo + 1) : "", to: "", fare: "" }];
                    })
                  }
                >
                  Thêm bậc
                </Button>
              </div>
            </div>
          ) : null}

          {tab === "TIME_BANDS" ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Khung giờ giảm giá</h3>
              <p className="tb-muted">Khung giờ thấp điểm giảm phần trăm giá vé trên toàn mạng. Các khung giờ không được chồng nhau.</p>
              {timeBands.length === 0 ? <p className="tb-muted">Hiện chưa có khung giờ giảm giá nào.</p> : null}
              {timeBands.map((t, i) => (
                <div key={i} className="tb-form-grid-4" style={{ alignItems: "end" }}>
                  <FormField id={`tb-s-${i}`} label="Từ giờ (HH:MM)">
                    <input id={`tb-s-${i}`} className="tb-input" value={t.start} placeholder="09:00" onChange={(e) => setTimeBandField(i, "start", e.target.value)} />
                  </FormField>
                  <FormField id={`tb-e-${i}`} label="Đến giờ (HH:MM)">
                    <input id={`tb-e-${i}`} className="tb-input" value={t.end} placeholder="15:00" onChange={(e) => setTimeBandField(i, "end", e.target.value)} />
                  </FormField>
                  <FormField id={`tb-p-${i}`} label="Giảm (%)">
                    <input id={`tb-p-${i}`} type="number" min={0} max={100} className="tb-input" value={t.pct} onChange={(e) => setTimeBandField(i, "pct", e.target.value)} />
                  </FormField>
                  <Button variant="secondary" size="table" onClick={() => setTimeBands((list) => list.filter((_, j) => j !== i))}>
                    Bỏ
                  </Button>
                </div>
              ))}
              {timeBandCheck.error ? <p style={{ color: "var(--mau-tu-choi)", margin: 0 }}>{timeBandCheck.error}</p> : null}
              <div>
                <Button variant="secondary" size="table" onClick={() => setTimeBands((list) => [...list, { start: "09:00", end: "15:00", pct: "15" }])}>
                  Thêm khung giờ
                </Button>
              </div>
            </div>
          ) : null}

          {tab === "POLICY" ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Chính sách: các quy định chỉnh được</h3>
              <p className="tb-muted">Mức giảm, độ tuổi, thời gian chờ và các ngưỡng mà hệ thống đang áp dụng.</p>
              <FormField id="pol-key" label="Tham số">
                <select id="pol-key" className="tb-input" value={policyKey} onChange={(e) => { setPolicyKey(e.target.value); setPolicyValue(""); }}>
                  {groupPolicies(meta.policies).map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.items.map((p) => (
                        <option key={p.key} value={p.key}>
                          {policyName(p.key)} (đang chạy: {policyText(p.key, p.value)})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </FormField>
              {POLICIES[policyKey] ? <p className="tb-muted">{POLICIES[policyKey].help}</p> : null}
              <FormField
                id="pol-val"
                label={`Giá trị mới${POLICIES[policyKey]?.kind === "money" ? " (đồng)" : POLICIES[policyKey]?.unit ? ` (${POLICIES[policyKey].unit})` : ""}`}
              >
                <PolicyValue id="pol-val" name={policyKey} value={policyValue} current={policyMap[policyKey] ?? ""} onChange={setPolicyValue} />
              </FormField>
            </div>
          ) : null}

          {tab === "CAP" ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Trần giá ngày, tuần</h3>
              <p className="tb-muted">Trần là số tiền nhiều nhất khách phải trả trong một ngày hoặc một tuần. Trả đủ trần thì các lượt sau đi 0đ.</p>
              <p className="tb-muted">Lưu ý: trần tuần chỉ có hiệu lực từ thứ Hai.</p>
              <FormField id="cap-key" label="Tham số trần">
                <select id="cap-key" className="tb-input" value={capKey} onChange={(e) => { setCapKey(e.target.value); setCapValue(""); }}>
                  <option value="CAP_DAY_RIDES">
                    {policyName("CAP_DAY_RIDES")} (đang chạy: {policyText("CAP_DAY_RIDES", policyMap.CAP_DAY_RIDES ?? "")})
                  </option>
                  <option value="CAP_DAY_ENABLED">
                    {policyName("CAP_DAY_ENABLED")} (đang chạy: {policyText("CAP_DAY_ENABLED", policyMap.CAP_DAY_ENABLED ?? "")})
                  </option>
                  <option value="CAP_WEEK_RIDES">
                    {policyName("CAP_WEEK_RIDES")} (đang chạy: {policyText("CAP_WEEK_RIDES", policyMap.CAP_WEEK_RIDES ?? "")})
                  </option>
                  <option value="CAP_WEEK_ENABLED">
                    {policyName("CAP_WEEK_ENABLED")} (đang chạy: {policyText("CAP_WEEK_ENABLED", policyMap.CAP_WEEK_ENABLED ?? "")})
                  </option>
                </select>
              </FormField>
              <p className="tb-muted">{POLICIES[capKey].help}</p>
              <FormField id="cap-val" label="Giá trị mới">
                <PolicyValue id="cap-val" name={capKey} value={capValue} current={policyMap[capKey] ?? ""} onChange={setCapValue} />
              </FormField>
            </div>
          ) : null}

          {tab === "PASS" ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Giá vé ngày, tuần, tháng</h3>
              <FormField id="pass-kind" label="Loại vé kỳ">
                <select
                  id="pass-kind"
                  className="tb-input"
                  value={passKind}
                  onChange={(e) => {
                    setPassKind(e.target.value as typeof passKind);
                    setPassPrice("");
                  }}
                >
                  <option value="DAY">Vé ngày</option>
                  <option value="WEEK">Vé tuần</option>
                  <option value="MONTH_ROUTE">Vé tháng 1 tuyến</option>
                  <option value="MONTH_ALL">Vé tháng toàn mạng</option>
                </select>
              </FormField>
              <FormField id="pass-price" label="Giá mới (đồng)">
                <MoneyInput id="pass-price" className="tb-input" value={passPrice} placeholder={String(foundPass?.price ?? 0)} onChange={setPassPrice} />
              </FormField>
            </div>
          ) : null}

          <div className="tb-form-grid-2" style={{ marginTop: 16 }}>
            <FormField id="fp-eff" label="Hiệu lực từ">
              <input id="fp-eff" type="date" className="tb-input" value={defaultEff} onChange={(e) => setEffectiveFrom(e.target.value)} />
            </FormField>
            <FormField id="fp-dno" label="Số quyết định (bắt buộc khi đổi giá vé có trợ giá)">
              <input id="fp-dno" className="tb-input" value={decisionNo} placeholder="VD: QĐ-123/2026/UBND" onChange={(e) => setDecisionNo(e.target.value)} />
            </FormField>
          </div>
          <div style={{ marginTop: 14 }}>
            <FormField id="fp-reason" label="Lý do">
              <input id="fp-reason" className="tb-input" value={reason} placeholder="Điều chỉnh theo quyết định của thành phố" onChange={(e) => setReason(e.target.value)} />
            </FormField>
          </div>

          {!hasChanges && !validationErr ? (
            <p className="tb-muted" style={{ marginTop: 14, marginBottom: 0 }}>
              Chưa có thay đổi nào so với cấu hình đang chạy.
            </p>
          ) : null}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 20, flexWrap: "wrap" }}>
            <Button variant="secondary" disabled={busy || !hasChanges || Boolean(validationErr)} onClick={() => void saveOrSubmit(false)}>
              Lưu nháp
            </Button>
            <Button variant="primary" disabled={busy || !hasChanges || Boolean(validationErr)} onClick={() => setConfirmOpen(true)}>
              Gửi Admin duyệt
            </Button>
          </div>
        </div>

        {/* Khung so sánh Trước / Sau */}
        <div className="tb-summary-dark">
          <h3 style={{ marginBottom: 6 }}>So sánh trước và sau</h3>
          <p style={{ fontSize: 13, opacity: 0.85, marginBottom: 16 }}>
            Hiệu lực dự kiến: <strong>{formatVnDate(defaultEff)}</strong> · {meta.routes.length} tuyến
          </p>
          <div style={{ display: "grid", gap: 12, fontSize: 14 }}>
            <div>
              <div style={{ opacity: 0.78, fontSize: 12, marginBottom: 4 }}>Đang chạy</div>
              <div>{beforeSummary}</div>
            </div>
            <div style={{ borderTop: "1px solid color-mix(in srgb, var(--mau-trang-nga) 18%, transparent)", paddingTop: 10 }}>
              <div style={{ opacity: 0.78, fontSize: 12, marginBottom: 4 }}>Đề xuất mới</div>
              <strong style={{ color: "var(--mau-vang-dong)" }}>{afterSummary}</strong>
            </div>
            {tab === "FARE" && fg ? (
              <div style={{ borderTop: "1px solid color-mix(in srgb, var(--mau-trang-nga) 18%, transparent)", paddingTop: 10, display: "flex", justifyContent: "space-between" }}>
                <span>Giảm HSSV hiện hành</span>
                <strong className="tb-num" style={{ color: "var(--mau-vang-dong)" }}>
                  {policyMap.STUDENT_PERCENT ?? 50}%
                </strong>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {confirmOpen ? (
        <Modal onClose={() => setConfirmOpen(false)} busy={busy} title="Xác nhận gửi Admin duyệt">
          <div style={{ display: "grid", gap: 10, fontSize: 14 }}>
            <div>
              <strong>Đang chạy:</strong> {beforeSummary}
            </div>
            <div>
              <strong>Đề xuất mới:</strong> {afterSummary}
            </div>
            <div>
              <strong>Ngày hiệu lực:</strong> {formatVnDate(defaultEff)}
              {decisionNo.trim() ? ` · Số QĐ: ${decisionNo.trim()}` : ""}
            </div>
            {reason.trim() ? (
              <div>
                <strong>Lý do:</strong> {reason.trim()}
              </div>
            ) : null}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
              <Button variant="secondary" onClick={() => setConfirmOpen(false)}>
                Quay lại
              </Button>
              <Button variant="primary" disabled={busy} onClick={() => void saveOrSubmit(true)}>
                Xác nhận gửi
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
      {versionsTarget ? (
        <FareGroupVersionsModal
          fareGroupId={versionsTarget.id}
          fareGroupName={versionsTarget.name}
          onClose={() => setVersionsTarget(null)}
        />
      ) : null}
    </section>
  );
}
