import React, { useCallback, useState } from "react";
import type { ChangeRequestItem, ChangeRequestMeta } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  DataTable,
  FormField,
  MoneyInput,
  PageHeader,
  StateView,
  Tabs,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";
import { groupPolicies, passName, POLICIES, policyName, policyText } from "../features/policies";

type EditorTab = "FARE" | "POLICY" | "CAP" | "PASS";

const TABS: Array<{ value: EditorTab; label: string }> = [
  { value: "FARE", label: "Bảng giá" },
  { value: "POLICY", label: "Chính sách" },
  { value: "CAP", label: "Trần ngày, tuần" },
  { value: "PASS", label: "Giá vé kỳ" },
];

/** Ô giá trị mới theo đúng kiểu của tham số: tiền, bật/tắt, lựa chọn hay số. */
function PolicyValue({ id, name, value, current, onChange }: { id: string; name: string; value: string; current: string; onChange: (v: string) => void }) {
  const p = POLICIES[name];
  if (p?.kind === "money") {
    return <MoneyInput id={id} className="tb-input" value={value} placeholder={current} onChange={onChange} />;
  }
  if (p?.kind === "bool" || p?.kind === "choice") {
    const choices = p.choices ?? [{ value: "true", label: "Bật" }, { value: "false", label: "Tắt" }];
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
  return <input id={id} className="tb-input" inputMode="decimal" value={value} placeholder={current} onChange={(e) => onChange(e.target.value)} />;
}

const CR_KIND: Record<string, string> = { FARE: "Giá vé", POLICY: "Chính sách", ROUTE: "Tuyến", REFUND: "Hoàn tiền", COMPANY: "Đơn vị", PAYEE: "Tài khoản nhận tiền" };
const CR_STATUS: Record<string, string> = { DRAFT: "Bản nháp", PENDING: "Chờ duyệt", APPROVED: "Đã duyệt", REJECTED: "Bị từ chối", CANCELLED: "Đã rút lại" };

/** "policy:STUDENT_PERCENT", "pass_price:DAY:…" thành tên đọc được. */
function targetName(key: string, after?: unknown): string {
  if (key.startsWith("fare_group:new:")) return `Nhóm giá mới: ${(after as { name?: string } | null)?.name ?? ""}`;
  const [head, value = ""] = key.split(":");
  if (head === "policy") return policyName(value);
  if (head === "pass_price") return `Giá vé ${passName(value)}`;
  if (head === "fare_group") return "Giá vé lượt";
  if (head === "fare_stop_bands") return "Giá theo số trạm";
  if (head === "payee") return "Tài khoản VietQR";
  if (head === "route") return "Tuyến";
  return key;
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

export function FaresPoliciesPage() {
  const { api } = useAuth();
  const [tab, setTab] = useState<EditorTab>("FARE");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { busy, run } = useAsyncAction();

  const metaRes = useResource<ChangeRequestMeta>(useCallback(() => api.getChangeRequestMeta(), [api]));
  const crRes = useResource<{ items: ChangeRequestItem[] }>(
    useCallback(() => api.listChangeRequests({ limit: 20 }), [api]),
  );

  // Common compose fields
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [decisionNo, setDecisionNo] = useState("");
  const [reason, setReason] = useState("");

  // AB2 state
  const [fareValue, setFareValue] = useState("");
  const [groupId, setGroupId] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newBands, setNewBands] = useState<Array<{ from: string; to: string; fare: string }>>([]);
  // AB3 state
  const [policyKey, setPolicyKey] = useState("STUDENT_PERCENT");
  const [policyValue, setPolicyValue] = useState("");
  // AB26 state
  const [capKey, setCapKey] = useState("CAP_DAY_RIDES");
  const [capValue, setCapValue] = useState("");
  // AB27 state
  const [passKind, setPassKind] = useState<"DAY" | "WEEK" | "MONTH_ROUTE" | "MONTH_ALL">("MONTH_ALL");
  const [passPrice, setPassPrice] = useState("");

  if (metaRes.loading && !metaRes.data) return <StateView kind="loading" />;
  if (metaRes.error || !metaRes.data) {
    return (
      <section className="tb-page">
        <StateView kind="error" message={errorText(metaRes.error, "Không tải được cấu hình giá.")} />
      </section>
    );
  }

  const meta = metaRes.data;
  const fg = meta.fare_groups.find((g) => g.id === groupId) ?? meta.fare_groups[0];
  const policyMap = Object.fromEntries(meta.policies.map((p) => [p.key, p.value]));
  const defaultEff = effectiveFrom || (tab === "CAP" && capKey.includes("WEEK") ? nextMondayIso(meta.today) : addDaysIso(meta.today, 7));

  function setBand(index: number, field: "from" | "to" | "fare", value: string) {
    setNewBands((list) => list.map((b, i) => (i === index ? { ...b, [field]: value } : b)));
  }

  async function saveOrSubmit(submit: boolean) {
    setMsg(null);
    if (tab === "FARE" && adding) {
      const missing = !newName.trim() || !fareValue || newBands.some((b) => !b.from || !b.fare);
      if (missing) {
        setMsg({ tone: "error", text: "Nhập tên nhóm, giá vé, và đủ trạm đầu cùng giá cho từng bậc." });
        return;
      }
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
              ...(newBands.length
                ? { bands: newBands.map((b) => ({ from_stops: Number(b.from), to_stops: b.to ? Number(b.to) : null, fare: Number(b.fare) })) }
                : {}),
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
        } else if (tab === "FARE") {
          if (!fg) return;
          const num = Number(fareValue || fg.base_fare);
          await api.createChangeRequest({
            kind: "FARE",
            target_key: `fare_group:${fg.id}`,
            after: { fare_group_id: fg.id, name: fg.name, base_fare: num, subsidized: true },
            reason: reason.trim() || `Điều chỉnh giá nhóm ${fg.name}`,
            decision_no: decisionNo.trim() || null,
            effective_from: defaultEff,
            submit,
          });
        } else if (tab === "POLICY") {
          const val = policyValue.trim() || policyMap[policyKey] || "";
          await api.createChangeRequest({
            kind: "POLICY",
            target_key: `policy:${policyKey}`,
            after: { key: policyKey, value: val },
            reason: reason.trim() || `Cập nhật: ${policyName(policyKey)}`,
            effective_from: defaultEff,
            submit,
          });
        } else if (tab === "CAP") {
          const val = capValue.trim() || policyMap[capKey] || "";
          await api.createChangeRequest({
            kind: "POLICY",
            target_key: `policy:${capKey}`,
            after: { key: capKey, value: val },
            reason: reason.trim() || `Cập nhật: ${policyName(capKey)}`,
            effective_from: defaultEff,
            submit,
          });
        } else {
          const foundPass = meta.pass_prices.find((p) => p.kind === passKind);
          const fgPart = foundPass?.fare_group_id ?? "ALL";
          const price = Number(passPrice || foundPass?.price || 0);
          await api.createChangeRequest({
            kind: "FARE",
            target_key: `pass_price:${passKind}:${fgPart}`,
            after: { kind: passKind, fare_group_id: foundPass?.fare_group_id ?? null, price, subsidized: true },
            reason: reason.trim() || `Điều chỉnh giá vé kỳ ${passKind}`,
            decision_no: decisionNo.trim() || null,
            effective_from: defaultEff,
            submit,
          });
        }
        setMsg({
          tone: "ok",
          text: submit ? "Đã gửi yêu cầu thay đổi chờ Admin duyệt." : "Đã lưu bản nháp.",
        });
        setReason("");
        await crRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể gửi yêu cầu.") });
      }
    });
  }

  async function doCancel(id: string) {
    setMsg(null);
    await run(async () => {
      try {
        await api.cancelChangeRequest(id);
        setMsg({ tone: "ok", text: "Đã rút lại yêu cầu." });
        await crRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể rút lại yêu cầu.") });
      }
    });
  }

  async function doSubmitDraft(id: string) {
    setMsg(null);
    await run(async () => {
      try {
        await api.submitChangeRequest(id);
        setMsg({ tone: "ok", text: "Đã gửi bản nháp chờ Admin duyệt." });
        await crRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể gửi bản nháp.") });
      }
    });
  }

  const crCols: Column<ChangeRequestItem>[] = [
    { key: "kind", header: "Loại", width: 120, render: (r) => CR_KIND[r.kind] ?? r.kind },
    { key: "target", header: "Mục", width: 260, render: (r) => <strong>{targetName(r.target_key, r.after)}</strong> },
    { key: "eff", header: "Hiệu lực", width: 120, render: (r) => r.effective_from?.split("-").reverse().join("/") ?? "—" },
    {
      key: "status",
      header: "Trạng thái",
      width: 120,
      render: (r) => (
        <Badge tone={r.status === "APPROVED" ? "tot" : r.status === "REJECTED" ? "xau" : r.status === "PENDING" ? "cho" : "trung-tinh"}>
          {CR_STATUS[r.status] ?? r.status}
        </Badge>
      ),
    },
    {
      key: "act",
      header: "",
      width: 180,
      align: "right",
      render: (r) => (
        <div className="tb-table-actions">
          {r.status === "DRAFT" ? (
            <Button size="table" variant="primary" disabled={busy} onClick={() => void doSubmitDraft(r.id)}>
              Gửi
            </Button>
          ) : null}
          {r.status === "DRAFT" || r.status === "PENDING" ? (
            <Button size="table" variant="secondary" disabled={busy} onClick={() => void doCancel(r.id)}>
              Rút lại
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="ab2-title">
      <PageHeader id="ab2-title" title="Giá và chính sách" subtitle="Mọi thay đổi đều phải qua Admin duyệt trước ngày hiệu lực">
        <Tabs label="Loại cấu hình" items={TABS} value={tab} onChange={(v) => { setTab(v); setMsg(null); }} />
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "1.35fr 0.65fr", gap: 24, marginBottom: 28, alignItems: "start" }}>
        <div style={{ background: "var(--mau-trang-nga)", borderRadius: 20, padding: 24, border: "1px solid var(--mau-duong-ke)" }}>
          {tab === "FARE" && adding ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Thêm nhóm giá</h3>
              <p className="tb-muted">Nhóm chỉ được tạo sau khi Admin duyệt. Khi đó vào màn Tuyến để chuyển tuyến sang nhóm này.</p>
              <FormField id="ab2-new-name" label="Tên nhóm">
                <input id="ab2-new-name" className="tb-input" maxLength={100} value={newName} placeholder="VD: Ngoại thành" onChange={(e) => setNewName(e.target.value)} />
              </FormField>
              <FormField id="ab2-new-fare" label="Giá vé lượt (đồng)">
                <MoneyInput id="ab2-new-fare" className="tb-input" value={fareValue} onChange={setFareValue} />
              </FormField>
              <p className="tb-muted">Bậc giá theo số trạm (không bắt buộc, chỉ dùng cho tuyến tính theo số trạm). Để trống "Đến trạm" nghĩa là trở lên.</p>
              {newBands.map((b, i) => (
                <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.2fr auto", gap: 10, alignItems: "end" }}>
                  <FormField id={`ab2-from-${i}`} label="Từ trạm">
                    <input id={`ab2-from-${i}`} type="number" min={1} className="tb-input" value={b.from} onChange={(e) => setBand(i, "from", e.target.value)} />
                  </FormField>
                  <FormField id={`ab2-to-${i}`} label="Đến trạm">
                    <input id={`ab2-to-${i}`} type="number" min={1} className="tb-input" value={b.to} onChange={(e) => setBand(i, "to", e.target.value)} />
                  </FormField>
                  <FormField id={`ab2-bfare-${i}`} label="Giá (đồng)">
                    <MoneyInput id={`ab2-bfare-${i}`} className="tb-input" value={b.fare} onChange={(v) => setBand(i, "fare", v)} />
                  </FormField>
                  <Button variant="secondary" size="table" onClick={() => setNewBands((list) => list.filter((_, j) => j !== i))}>
                    Bỏ
                  </Button>
                </div>
              ))}
              <div style={{ display: "flex", gap: 12 }}>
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
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <h3>Giá vé lượt</h3>
                <Button variant="secondary" size="table" onClick={() => { setAdding(true); setFareValue(""); setMsg(null); }}>
                  Thêm nhóm giá
                </Button>
              </div>
              <FormField id="ab2-group" label="Nhóm giá (các tuyến cùng một mức giá)">
                <select id="ab2-group" className="tb-input" value={fg.id} onChange={(e) => { setGroupId(e.target.value); setFareValue(""); }}>
                  {meta.fare_groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.base_fare.toLocaleString("vi-VN")}đ)
                    </option>
                  ))}
                </select>
              </FormField>
              <p className="tb-muted">
                {fg.valid_from && fg.valid_from > meta.today ? "Sắp áp dụng" : "Đang chạy"}: {fg.base_fare.toLocaleString("vi-VN")}đ (từ {fg.valid_from ?? "—"})
              </p>
              <FormField id="ab2-fare" label="Giá cơ bản mới (đồng)">
                <MoneyInput id="ab2-fare" className="tb-input" value={fareValue} placeholder={String(fg.base_fare)} onChange={setFareValue} />
              </FormField>
            </div>
          ) : null}

          {tab === "POLICY" ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Chính sách: các quy định chỉnh được</h3>
              <p className="tb-muted">Mức giảm, độ tuổi, thời gian chờ và các ngưỡng mà hệ thống đang áp dụng.</p>
              <FormField id="ab3-key" label="Tham số">
                <select id="ab3-key" className="tb-input" value={policyKey} onChange={(e) => { setPolicyKey(e.target.value); setPolicyValue(""); }}>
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
              <FormField id="ab3-val" label={`Giá trị mới${POLICIES[policyKey]?.kind === "money" ? " (đồng)" : POLICIES[policyKey]?.unit ? ` (${POLICIES[policyKey].unit})` : ""}`}>
                <PolicyValue id="ab3-val" name={policyKey} value={policyValue} current={policyMap[policyKey] ?? ""} onChange={setPolicyValue} />
              </FormField>
            </div>
          ) : null}

          {tab === "CAP" ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Trần giá ngày, tuần</h3>
              <p className="tb-muted">Trần là số tiền nhiều nhất khách phải trả trong một ngày hoặc một tuần. Trả đủ trần thì các lượt sau đi 0đ.</p>
              <p className="tb-muted">Lưu ý: trần tuần chỉ có hiệu lực từ thứ Hai.</p>
              <FormField id="ab26-key" label="Tham số trần">
                <select id="ab26-key" className="tb-input" value={capKey} onChange={(e) => { setCapKey(e.target.value); setCapValue(""); }}>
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
              <FormField id="ab26-val" label="Giá trị mới">
                <PolicyValue id="ab26-val" name={capKey} value={capValue} current={policyMap[capKey] ?? ""} onChange={setCapValue} />
              </FormField>
            </div>
          ) : null}

          {tab === "PASS" ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Giá vé ngày, tuần, tháng</h3>
              <FormField id="ab27-kind" label="Loại vé kỳ">
                <select id="ab27-kind" className="tb-input" value={passKind} onChange={(e) => setPassKind(e.target.value as typeof passKind)}>
                  <option value="DAY">Vé ngày</option>
                  <option value="WEEK">Vé tuần</option>
                  <option value="MONTH_ROUTE">Vé tháng 1 tuyến</option>
                  <option value="MONTH_ALL">Vé tháng toàn mạng</option>
                </select>
              </FormField>
              <FormField id="ab27-price" label="Giá mới (đồng)">
                <MoneyInput id="ab27-price" className="tb-input" value={passPrice} placeholder={String(meta.pass_prices.find((p) => p.kind === passKind)?.price ?? 0)} onChange={setPassPrice} />
              </FormField>
            </div>
          ) : null}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginTop: 16 }}>
            <FormField id="ab-eff" label="Hiệu lực từ">
              <input id="ab-eff" type="date" className="tb-input" value={defaultEff} onChange={(e) => setEffectiveFrom(e.target.value)} />
            </FormField>
            <FormField id="ab-dno" label="Số quyết định (bắt buộc khi đổi giá vé có trợ giá)">
              <input id="ab-dno" className="tb-input" value={decisionNo} placeholder="VD: QĐ-123/2026/UBND" onChange={(e) => setDecisionNo(e.target.value)} />
            </FormField>
          </div>
          <div style={{ marginTop: 14 }}>
            <FormField id="ab-reason" label="Lý do">
              <input id="ab-reason" className="tb-input" value={reason} placeholder="Điều chỉnh theo quyết định của thành phố" onChange={(e) => setReason(e.target.value)} />
            </FormField>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 20 }}>
            <Button variant="secondary" disabled={busy} onClick={() => void saveOrSubmit(false)}>
              Lưu nháp
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void saveOrSubmit(true)}>
              Gửi Admin duyệt
            </Button>
          </div>
        </div>

        {/* Khung xem trước kiểu AB2.webp */}
        <div
          style={{
            background: "var(--mau-xanh-dong-co)",
            color: "var(--mau-trang-nga)",
            border: "1.5px solid var(--mau-vang-dong)",
            borderRadius: 20,
            padding: 24,
          }}
        >
          <h3 style={{ marginBottom: 6 }}>Xem trước</h3>
          <p style={{ fontSize: 13, opacity: 0.85, marginBottom: 16 }}>
            {meta.routes.length} tuyến trên hệ thống
          </p>
          {tab === "FARE" && fg ? (
            <div style={{ display: "grid", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Giá thường</span>
                <strong className="tb-num" style={{ color: "var(--mau-vang-dong)" }}>
                  {Number(fareValue || (adding ? 0 : fg.base_fare)).toLocaleString("vi-VN")}đ
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Giảm HSSV</span>
                <strong className="tb-num" style={{ color: "var(--mau-vang-dong)" }}>
                  {policyMap.STUDENT_PERCENT ?? 50}%
                </strong>
              </div>
            </div>
          ) : (
            <p style={{ fontSize: 14, opacity: 0.9 }}>
              Áp dụng từ ngày hiệu lực sau khi Admin duyệt. Lượt đi trước ngày đó vẫn tính theo bảng cũ.
            </p>
          )}
        </div>
      </div>

      <h3 style={{ marginBottom: 12 }}>Yêu cầu gần đây</h3>
      <DataTable
        className="tb-table--r68"
        columns={crCols}
        rows={crRes.data?.items ?? []}
        caption="Danh sách yêu cầu thay đổi gần đây"
      />
    </section>
  );
}
