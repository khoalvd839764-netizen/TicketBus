import React, { useCallback, useState } from "react";
import type { PayRateItem, PayrollPreview } from "@ticketbus/api-client";
import { AlertBanner, Button, FormField, PageHeader, StateView, MoneyInput } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { todayIsoLocal } from "../features/format";
import { useResource } from "../features/list/useResource";

export function PayrollPage() {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [duty, setDuty] = useState<"DRIVER" | "ATTENDANT" | "CASHIER">("ATTENDANT");
  const [unit, setUnit] = useState<"TRIP" | "HOUR">("TRIP");
  const [rate, setRate] = useState("60000");
  const [validFrom, setValidFrom] = useState(() => todayIsoLocal());
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const ratesRes = useResource<{ items: PayRateItem[] }>(useCallback(() => api.listPayRates(), [api]));
  const payrollRes = useResource<PayrollPreview>(useCallback(() => api.getPayrollPreview(month), [api, month]));

  // Chức danh đã có đơn giá thì không đặt lùi ngày được nữa
  const hasRate = (ratesRes.data?.items ?? []).some((r) => r.duty === duty);

  async function onSaveRate(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    await run(async () => {
      try {
        await api.createPayRate({ duty, unit, rate: Number(rate) || 0, valid_from: validFrom });
        setMsg({ tone: "ok", text: "Đã lưu đơn giá lương mới." });
        await Promise.all([ratesRes.reload(), payrollRes.reload()]);
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không lưu được đơn giá lương.") });
      }
    });
  }

  return (
    <section className="tb-page" aria-labelledby="ad10-title">
      <PageHeader
        id="ad10-title"
        title="Đơn giá và lương tạm tính"
        subtitle="Tạm tính, số chính thức theo bảng lương đơn vị · Đơn giá áp dụng theo ngày của ca làm"
      >
        <input type="month" className="tb-input" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Tháng lương" />
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.5fr", gap: 20, marginBottom: 24 }}>
        <form onSubmit={(e) => void onSaveRate(e)} className="tb-card" style={{ padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Đổi đơn giá lương</h3>
          <div style={{ display: "grid", gap: 12 }}>
            <FormField id="pr-duty" label="Chức danh">
              <select id="pr-duty" className="tb-input" value={duty} onChange={(e) => setDuty(e.target.value as typeof duty)}>
                <option value="DRIVER">Tài xế</option>
                <option value="ATTENDANT">Tiếp viên</option>
                <option value="CASHIER">Thu ngân</option>
              </select>
            </FormField>
            <FormField id="pr-unit" label="Đơn vị tính">
              <select id="pr-unit" className="tb-input" value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)}>
                <option value="TRIP">Theo chuyến</option>
                <option value="HOUR">Theo giờ</option>
              </select>
            </FormField>
            <FormField id="pr-rate" label="Đơn giá (đồng)">
              <MoneyInput id="pr-rate" className="tb-input" value={rate} onChange={setRate} />
            </FormField>
            <FormField id="pr-vf" label="Hiệu lực từ">
              <input id="pr-vf" type="date" className="tb-input" min={hasRate ? todayIsoLocal() : undefined} value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
            </FormField>
            <Button type="submit" variant="primary" disabled={busy}>
              Lưu đơn giá mới
            </Button>
          </div>
        </form>

        <div className="tb-card" style={{ padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Đơn giá đang áp dụng</h3>
          {ratesRes.loading && !ratesRes.data ? (
            <StateView kind="loading" />
          ) : (
            <table className="tb-table">
              <thead>
                <tr>
                  <th>Chức danh</th>
                  <th>Đơn vị</th>
                  <th>Đơn giá</th>
                  <th>Hiệu lực từ</th>
                </tr>
              </thead>
              <tbody>
                {(ratesRes.data?.items ?? []).map((r) => (
                  <tr key={r.id}>
                    <td>{r.duty === "DRIVER" ? "Tài xế" : r.duty === "ATTENDANT" ? "Tiếp viên" : "Thu ngân"}</td>
                    <td>{r.unit === "TRIP" ? "Chuyến" : "Giờ"}</td>
                    <td className="tb-num">{r.rate.toLocaleString("vi-VN")}đ</td>
                    <td className="tb-num">{r.valid_from}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <h3>Lương tạm tính tháng {month}</h3>
      {payrollRes.loading && !payrollRes.data ? (
        <StateView kind="loading" />
      ) : payrollRes.error ? (
        <StateView kind="error" message={errorText(payrollRes.error, "Không tải được bảng lương.")} />
      ) : (payrollRes.data?.items.length ?? 0) === 0 ? (
        <StateView kind="empty" message="Chưa có dữ liệu ca trong tháng này." />
      ) : (
        <table className="tb-table">
          <thead>
            <tr>
              <th>Nhân viên</th>
              <th>Chức danh</th>
              <th>Số ca</th>
              <th>Số chuyến</th>
              <th>Số giờ</th>
              <th>Tạm tính</th>
            </tr>
          </thead>
          <tbody>
            {(payrollRes.data?.items ?? []).map((p) => (
              <tr key={p.user_id}>
                <td>{p.full_name}</td>
                <td>{p.duty === "DRIVER" ? "Tài xế" : p.duty === "ATTENDANT" ? "Tiếp viên" : p.duty === "CASHIER" ? "Thu ngân" : p.duty}</td>
                <td className="tb-num">{p.shifts_count}</td>
                <td className="tb-num">{p.trips_count}</td>
                <td className="tb-num">{p.hours}</td>
                <td className="tb-num">
                  <strong>{p.estimated_pay.toLocaleString("vi-VN")}đ</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
