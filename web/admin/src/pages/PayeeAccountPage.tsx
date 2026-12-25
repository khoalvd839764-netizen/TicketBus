import React, { useCallback, useState } from "react";
import qrcode from "qrcode-generator";
import type { PayeeAccountState } from "@ticketbus/api-client";
import { AlertBanner, Button, FormField, PageHeader, StateView } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";

/** Mã QR đen trên nền trắng, chừa lề 4 ô. */
function QrImage({ value }: { value: string }) {
  const qr = qrcode(0, "M");
  qr.addData(value);
  qr.make();
  return <img alt="Mã VietQR xem thử" width={220} src={qr.createDataURL(4, 16)} />;
}

export function PayeeAccountPage() {
  const { api } = useAuth();
  const res = useResource<PayeeAccountState>(useCallback(() => api.getPayeeAccount(), [api]));
  const { busy, run } = useAsyncAction();
  const [form, setForm] = useState({ bank_bin: "", account_number: "", account_name: "", reason: "" });
  const [qr, setQr] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  if (res.loading && !res.data) return <StateView kind="loading" />;
  if (!res.data) {
    return <StateView kind="error" message={errorText(res.error, "Không tải được tài khoản nhận tiền.")} />;
  }
  const { current, pending_request_id: pending, banks } = res.data;
  const account = {
    bank_bin: form.bank_bin,
    account_number: form.account_number.trim(),
    account_name: form.account_name.trim(),
  };
  const filled = Boolean(account.bank_bin && account.account_number && account.account_name);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    // Đổi thông tin thì mã cũ không còn đúng
    if (key !== "reason") setQr(null);
    setMsg(null);
  };

  const preview = () =>
    run(async () => {
      try {
        setQr((await api.previewPayeeQr(account)).qr_payload);
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không tạo được mã xem thử.") });
      }
    });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      try {
        await api.createChangeRequest({
          kind: "PAYEE",
          target_key: "payee:VIETQR",
          after: account,
          reason: form.reason.trim(),
          submit: true,
        });
        setForm({ bank_bin: "", account_number: "", account_name: "", reason: "" });
        setQr(null);
        setMsg({ tone: "ok", text: "Đã gửi. Tài khoản mới có hiệu lực khi Admin duyệt." });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không gửi được yêu cầu.") });
      }
    });
  };

  return (
    <section className="tb-page" aria-labelledby="payee-title">
      <PageHeader id="payee-title" title="Tài khoản nhận tiền" subtitle="Tiền khách nạp ví qua VietQR chuyển vào tài khoản này" />

      <div className="tb-panel">
        <h2>Đang dùng</h2>
        {current ? (
          <p>
            <strong>{current.account_number}</strong> · {current.bank_name} · {current.account_name}
          </p>
        ) : (
          <p>Chưa có tài khoản. App Hành khách đang dùng cổng thanh toán giả lập.</p>
        )}
      </div>

      {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}
      {pending ? (
        <AlertBanner tone="info">Đang có một yêu cầu đổi tài khoản chờ Admin duyệt.</AlertBanner>
      ) : (
        <form onSubmit={submit}>
          <FormField id="payee-bank" label="Ngân hàng">
            <select id="payee-bank" className="tb-select" value={form.bank_bin} onChange={set("bank_bin")}>
              <option value="">Chọn ngân hàng</option>
              {banks.map((b) => (
                <option key={b.bin} value={b.bin}>
                  {b.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField id="payee-number" label="Số tài khoản">
            <input id="payee-number" className="tb-input" value={form.account_number} maxLength={19} autoComplete="off" onChange={set("account_number")} />
          </FormField>
          <FormField id="payee-name" label="Tên chủ tài khoản">
            <input id="payee-name" className="tb-input" value={form.account_name} maxLength={100} autoComplete="off" onChange={set("account_name")} />
          </FormField>
          <FormField id="payee-reason" label="Lý do">
            <input id="payee-reason" className="tb-input" value={form.reason} maxLength={1000} onChange={set("reason")} />
          </FormField>
          <div className="tb-page-actions">
            <Button type="button" variant="secondary" disabled={!filled || busy} onClick={() => void preview()}>
              Xem mã QR thử
            </Button>
            <Button type="submit" variant="primary" disabled={!filled || !form.reason.trim() || busy}>
              Gửi duyệt
            </Button>
          </div>
          {qr ? (
            <div className="tb-panel">
              <QrImage value={qr} />
              <p>Quét bằng app ngân hàng, kiểm đúng tên chủ tài khoản rồi mới gửi duyệt. Không cần chuyển tiền.</p>
            </div>
          ) : null}
        </form>
      )}
    </section>
  );
}
