import React, { useCallback, useState } from "react";
import type { BankDeposit } from "@ticketbus/api-client";
import { AlertBanner, Button, ConfirmModal, FormField, ListState, LoadError, MoneyInput, PageHeader, StateView } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime, formatMoney, formatVnDate, todayIsoLocal } from "../features/format";
import { usePagedList } from "../features/list/usePagedList";
import { useResource } from "../features/list/useResource";

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(new Error("Không đọc được tệp."));
    reader.readAsDataURL(file);
  });

/** Ghi nhận đã nộp tiền ca vào ngân hàng. Bản ghi không sửa, không xóa. */
export function BankDepositsPage() {
  const { api, adminMe } = useAuth();
  const { busy, run } = useAsyncAction();
  const waiting = useResource(useCallback(() => api.listDepositableShifts(), [api]));
  const list = usePagedList<BankDeposit>(useCallback((cursor) => api.listBankDeposits({ limit: 20, cursor }), [api]));
  const [picked, setPicked] = useState<string[]>([]);
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState(() => todayIsoLocal());
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [voiding, setVoiding] = useState<BankDeposit | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const shifts = waiting.data?.items ?? [];
  const chosen = shifts.filter((s) => picked.includes(s.shift_id));
  const expected = chosen.reduce((sum, s) => sum + s.amount, 0);
  const value = Number(amount) || 0;
  const differs = chosen.length > 0 && value > 0 && value !== expected;
  const ready = chosen.length > 0 && value > 0 && Boolean(file) && (!differs || Boolean(note.trim()));

  async function save() {
    if (!file) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.recordBankDeposit({
          amount: value,
          deposited_on: day,
          shift_ids: chosen.map((s) => s.shift_id),
          proof_base64: await toBase64(file),
          note: note.trim() || undefined,
        });
        setMsg({ tone: "ok", text: "Đã ghi nhận lần nộp ngân hàng." });
        setPicked([]);
        setAmount("");
        setNote("");
        setFile(null);
        setFormKey((k) => k + 1);
        await Promise.all([waiting.reload(), list.reload()]);
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không ghi được lần nộp.") });
      }
      setConfirm(false);
    });
  }

  async function voidDeposit(reason: string) {
    if (!voiding) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.voidBankDeposit(voiding.id, reason);
        setMsg({ tone: "ok", text: "Đã hủy phiếu. Các ca trở lại danh sách chờ nộp." });
        setPicked([]);
        await Promise.all([waiting.reload(), list.reload()]);
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không hủy được phiếu.") });
      }
      setVoiding(null);
    });
  }

  async function openProof(id: string) {
    try {
      const url = URL.createObjectURL(await api.getBankDepositProof(id));
      window.open(url, "_blank", "noopener");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      setMsg({ tone: "error", text: errorText(err, "Không mở được ảnh chứng từ.") });
    }
  }

  return (
    <section className="tb-page" aria-labelledby="bd-title">
      <PageHeader id="bd-title" title="Nộp ngân hàng" subtitle="Ghi nhận tiền ca đã nộp. Ghi nhầm thì một Quản lý khác hủy phiếu, rồi ghi lại." />
      {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}

      <h2 className="tb-section-title">Ca chờ nộp</h2>
      {!waiting.data ? (
        waiting.error ? <LoadError error={waiting.error} onRetry={() => void waiting.reload()} /> : <StateView kind="loading" />
      ) : !shifts.length ? (
        <StateView kind="empty" title="Không có ca nào chờ nộp" />
      ) : (
        <form
          key={formKey}
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) setConfirm(true);
          }}
        >
          <div className="tb-table-wrap">
            <table className="tb-table">
              <caption className="tb-sr-only">Ca chờ nộp ngân hàng</caption>
              <thead>
                <tr>
                  <th>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả ca chờ nộp"
                        checked={shifts.length > 0 && picked.length === shifts.length}
                        onChange={(e) =>
                          setPicked(e.target.checked ? shifts.map((s) => s.shift_id) : [])
                        }
                      />
                      <span>Chọn tất cả</span>
                    </label>
                  </th>
                  <th>Người làm ca</th>
                  <th>Loại ca</th>
                  <th>Mở ca</th>
                  <th>Tiền thực nhận</th>
                </tr>
              </thead>
              <tbody>
                {shifts.map((s) => (
                  <tr key={s.shift_id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Chọn ca của ${s.staff_name ?? "nhân viên"} ${formatDayTime(s.opened_at)}`}
                        checked={picked.includes(s.shift_id)}
                        onChange={(e) =>
                          setPicked((prev) => (e.target.checked ? [...prev, s.shift_id] : prev.filter((x) => x !== s.shift_id)))
                        }
                      />
                    </td>
                    <td>{s.staff_name}</td>
                    <td>{s.role === "CASHIER" ? "Ca quầy" : "Ca soát vé"}</td>
                    <td>{formatDayTime(s.opened_at)}</td>
                    <td className="tb-num">{formatMoney(s.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="tb-form-row" style={{ marginTop: 14, alignItems: "end" }}>
            <FormField id="bd-amount" label="Số tiền đã nộp (đồng)">
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <MoneyInput id="bd-amount" className="tb-input" value={amount} onChange={setAmount} />
                <span className="tb-muted">
                  Tổng: <strong className="tb-num">{formatMoney(expected)}</strong>
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="table"
                  disabled={busy || expected <= 0}
                  onClick={() => setAmount(String(expected))}
                >
                  Điền bằng tổng
                </Button>
              </div>
            </FormField>
            <FormField id="bd-day" label="Ngày nộp">
              <input id="bd-day" type="date" className="tb-input" max={todayIsoLocal()} value={day} onChange={(e) => setDay(e.target.value)} required />
            </FormField>
            <FormField id="bd-proof" label="Ảnh chứng từ (JPEG, PNG, tối đa 5 MB)">
              <input id="bd-proof" type="file" accept="image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </FormField>
          </div>
          <FormField id="bd-note" label={differs ? "Lý do số nộp khác tổng (bắt buộc)" : "Ghi chú"}>
            <input id="bd-note" className="tb-input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          </FormField>
          <Button type="submit" disabled={busy || !ready}>
            Ghi nhận đã nộp
          </Button>
        </form>
      )}

      <h2 className="tb-section-title">Đã nộp</h2>
      <ListState list={list} emptyTitle="Chưa ghi lần nộp nào">
        <div className="tb-table-wrap">
          <table className="tb-table">
            <caption className="tb-sr-only">Các lần nộp ngân hàng</caption>
            <thead>
              <tr>
                <th>Ngày nộp</th>
                <th>Số tiền</th>
                <th>Số ca</th>
                <th>Người ghi</th>
                <th>Ghi chú</th>
                <th>
                  <span className="tb-sr-only">Chứng từ</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((d) => (
                <tr key={d.id}>
                  <td>{formatVnDate(d.deposited_on)}</td>
                  <td className="tb-num">
                    {formatMoney(d.amount)}
                    {d.amount !== d.expected_amount ? <div className="tb-muted">Tổng ca {formatMoney(d.expected_amount)}</div> : null}
                  </td>
                  <td className="tb-num">{d.shifts.length}</td>
                  <td>{d.recorded_by_name}</td>
                  <td>
                    {d.note ?? "—"}
                    {d.voided ? (
                      <div className="tb-muted">
                        Đã hủy bởi {d.voided.by_name}: {d.voided.reason}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <Button size="table" variant="secondary" onClick={() => void openProof(d.id)}>
                        Xem chứng từ
                      </Button>
                      {!d.voided && d.recorded_by !== adminMe?.session.user_id ? (
                        <Button size="table" variant="danger" onClick={() => setVoiding(d)}>
                          Hủy phiếu
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListState>

      <ConfirmModal
        open={voiding !== null}
        title="Hủy phiếu nộp này?"
        description="Phiếu vẫn được giữ lại để tra cứu; các ca trở lại danh sách chờ nộp."
        confirmLabel="Hủy phiếu"
        danger
        requireReason
        busy={busy}
        onCancel={() => setVoiding(null)}
        onConfirm={(reason) => void voidDeposit(reason)}
      />
      <ConfirmModal
        open={confirm}
        title="Ghi nhận lần nộp này?"
        description={`Nộp ${formatMoney(value)} cho ${chosen.length} ca. Ghi rồi không sửa được; ghi nhầm thì Quản lý khác hủy.`}
        confirmLabel="Ghi nhận"
        busy={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={() => void save()}
      />
    </section>
  );
}
