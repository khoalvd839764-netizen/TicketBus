import React, { useCallback, useState } from "react";
import type { ChangeRequestItem, ChangeRequestMeta } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  DataTable,
  FormField,
  PageHeader,
  StateView,
  Tabs,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";

type EditorTab = "FARE" | "POLICY" | "CAP" | "PASS";

const TABS: Array<{ value: EditorTab; label: string }> = [
  { value: "FARE", label: "Bảng giá (AB2)" },
  { value: "POLICY", label: "Chính sách (AB3)" },
  { value: "CAP", label: "Trần ngày, tuần (AB26)" },
  { value: "PASS", label: "Giá vé kỳ (AB27)" },
];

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
  // AB3 state
  const [policyKey, setPolicyKey] = useState("STUDENT_DISCOUNT_PERCENT");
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
  const fg = meta.fare_groups[0];
  const policyMap = Object.fromEntries(meta.policies.map((p) => [p.key, p.value]));
  const defaultEff = effectiveFrom || (tab === "CAP" && capKey.includes("WEEK") ? nextMondayIso(meta.today) : addDaysIso(meta.today, 7));

  async function saveOrSubmit(submit: boolean) {
    setMsg(null);
    await run(async () => {
      try {
        if (tab === "FARE") {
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
            reason: reason.trim() || `Cập nhật chính sách ${policyKey}`,
            effective_from: defaultEff,
            submit,
          });
        } else if (tab === "CAP") {
          const val = capValue.trim() || policyMap[capKey] || "";
          await api.createChangeRequest({
            kind: "POLICY",
            target_key: `policy:${capKey}`,
            after: { key: capKey, value: val },
            reason: reason.trim() || `Cập nhật trần giá ${capKey}`,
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
    { key: "kind", header: "Loại", width: 100, render: (r) => r.kind },
    { key: "target", header: "Mục", width: 220, render: (r) => <strong>{r.target_key}</strong> },
    { key: "eff", header: "Hiệu lực", width: 120, render: (r) => r.effective_from ?? "—" },
    {
      key: "status",
      header: "Trạng thái",
      width: 120,
      render: (r) => (
        <Badge tone={r.status === "APPROVED" ? "tot" : r.status === "REJECTED" ? "xau" : r.status === "PENDING" ? "cho" : "trung-tinh"}>
          {r.status}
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
          {tab === "FARE" && fg ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Nhóm giá: {fg.name}</h3>
              <p className="tb-muted">Đang chạy: {fg.base_fare.toLocaleString("vi-VN")}đ (từ {fg.valid_from ?? "—"})</p>
              <FormField id="ab2-fare" label="Giá cơ bản mới (đồng)">
                <input id="ab2-fare" type="number" className="tb-input" value={fareValue} placeholder={String(fg.base_fare)} onChange={(e) => setFareValue(e.target.value)} />
              </FormField>
            </div>
          ) : null}

          {tab === "POLICY" ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Chính sách theo tuổi và ưu đãi</h3>
              <FormField id="ab3-key" label="Tham số">
                <select id="ab3-key" className="tb-input" value={policyKey} onChange={(e) => setPolicyKey(e.target.value)}>
                  {meta.policies.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.key} (đang chạy: {p.value})
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField id="ab3-val" label="Giá trị mới">
                <input id="ab3-val" className="tb-input" value={policyValue} placeholder={policyMap[policyKey] ?? ""} onChange={(e) => setPolicyValue(e.target.value)} />
              </FormField>
            </div>
          ) : null}

          {tab === "CAP" ? (
            <div style={{ display: "grid", gap: 16 }}>
              <h3>Trần giá ngày, tuần</h3>
              <p className="tb-muted">Lưu ý: trần tuần chỉ có hiệu lực từ thứ Hai.</p>
              <FormField id="ab26-key" label="Tham số trần">
                <select id="ab26-key" className="tb-input" value={capKey} onChange={(e) => setCapKey(e.target.value)}>
                  <option value="CAP_DAY_RIDES">Số lượt trần ngày (hiện tại: {policyMap.CAP_DAY_RIDES ?? "3"})</option>
                  <option value="CAP_DAY_ENABLED">Bật trần ngày 1/0 (hiện tại: {policyMap.CAP_DAY_ENABLED ?? "1"})</option>
                  <option value="CAP_WEEK_RIDES">Số lượt trần tuần (hiện tại: {policyMap.CAP_WEEK_RIDES ?? "15"})</option>
                  <option value="CAP_WEEK_ENABLED">Bật trần tuần 1/0 (hiện tại: {policyMap.CAP_WEEK_ENABLED ?? "1"})</option>
                </select>
              </FormField>
              <FormField id="ab26-val" label="Giá trị mới">
                <input id="ab26-val" className="tb-input" value={capValue} placeholder={policyMap[capKey] ?? ""} onChange={(e) => setCapValue(e.target.value)} />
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
                <input id="ab27-price" type="number" className="tb-input" value={passPrice} placeholder={String(meta.pass_prices.find((p) => p.kind === passKind)?.price ?? 0)} onChange={(e) => setPassPrice(e.target.value)} />
              </FormField>
            </div>
          ) : null}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginTop: 16 }}>
            <FormField id="ab-eff" label="Hiệu lực từ">
              <input id="ab-eff" type="date" className="tb-input" value={defaultEff} onChange={(e) => setEffectiveFrom(e.target.value)} />
            </FormField>
            <FormField id="ab-dno" label="Số quyết định (bắt buộc với FARE trợ giá)">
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
                  {Number(fareValue || fg.base_fare).toLocaleString("vi-VN")}đ
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Giảm HSSV</span>
                <strong className="tb-num" style={{ color: "var(--mau-vang-dong)" }}>
                  {policyMap.STUDENT_DISCOUNT_PERCENT ?? 50}%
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
