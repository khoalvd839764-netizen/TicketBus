import React, { useState } from "react";
import {
  AlertBanner,
  Badge,
  Button,
  PageHeader,
  RevealPhoneButton,
  StateView,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime, formatMoney } from "../features/format";

type PassengerRecord = Awaited<ReturnType<ReturnType<typeof useAuth>["api"]["lookupCenterPassengers"]>>["items"][number];

/** BUG-001: Màn tra cứu tổng hợp khách hàng (Ví, Thẻ, WalletTransactions, ScanLogs) cho CENTER_CARE. */
export function PassengerLookupPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<PassengerRecord[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function onSearch(e: React.FormEvent) {
    e.preventDefault();
    const term = q.trim();
    if (term.length < 2) {
      setErr("Nhập đủ số điện thoại, tên, hoặc 4 số cuối thẻ.");
      return;
    }
    setErr(null);
    await run(async () => {
      try {
        const res = await api.lookupCenterPassengers(term);
        setItems(res.items);
      } catch (e) {
        setErr(errorText(e, "Không thể tra cứu thông tin khách hàng."));
      }
    });
  }

  return (
    <section className="tb-page" aria-labelledby="pax-lookup-title">
      <PageHeader
        id="pax-lookup-title"
        title="Tra cứu tổng hợp khách hàng"
        subtitle="Xem số dư ví, nợ, thẻ NFC, sổ cái giao dịch và lịch sử quét vé (có ghi nhật ký kiểm toán)"
      />

      <form onSubmit={(e) => void onSearch(e)} style={{ display: "flex", gap: 10, marginBottom: 18 }}>
        <input
          type="search"
          className="tb-input"
          style={{ maxWidth: 420 }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Nhập đủ số điện thoại, tên, hoặc 4 số cuối thẻ"
          aria-label="Tìm khách hàng"
        />
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Đang tìm..." : "Tra cứu"}
        </Button>
      </form>

      {err ? (
        <div style={{ marginBottom: 14 }}>
          <AlertBanner tone="error">{err}</AlertBanner>
        </div>
      ) : null}

      {items === null ? (
        <StateView kind="empty" title="Nhập thông tin để tra cứu khách hàng" message="Nhập đủ số điện thoại, tên, hoặc 4 số cuối thẻ." />
      ) : items.length === 0 ? (
        <StateView kind="empty" title="Không tìm thấy khách hàng phù hợp" />
      ) : (
        <div style={{ display: "grid", gap: 18 }}>
          {items.map((p) => (
            <div key={p.user_id} className="tb-card" style={{ padding: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
                <div>
                  <h3 style={{ margin: 0 }}>{p.full_name || "Khách hàng chưa đặt tên"}</h3>
                  <div className="tb-muted" style={{ marginTop: 4 }}>
                    SĐT: <strong>{p.phone_masked}</strong> · Trạng thái:{" "}
                    <Badge tone={p.status === "ACTIVE" ? "tot" : "xau"}>{p.status}</Badge>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <RevealPhoneButton userId={p.user_id} maskedPhone={p.phone_masked} />
                  <Badge tone="tot">Ví: {formatMoney(p.wallet_balance)}</Badge>
                  {p.debt_balance > 0 ? <Badge tone="xau">Nợ: {formatMoney(p.debt_balance)}</Badge> : null}
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div>
                  <h4 style={{ marginTop: 0, marginBottom: 8 }}>Thẻ NFC ({p.cards.length})</h4>
                  {p.cards.length === 0 ? (
                    <p className="tb-muted">Không có thẻ vật lý.</p>
                  ) : (
                    <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
                      {p.cards.map((c) => (
                        <li key={c.id}>
                          <button
                            type="button"
                            className="tb-link"
                            onClick={() => onNavigate(`/center/cards/${c.id}`)}
                          >
                            Thẻ ••••{c.uid_suffix}
                          </button>{" "}
                          ({c.card_type} · {c.status})
                        </li>
                      ))}
                    </ul>
                  )}

                  <h4 style={{ marginTop: 16, marginBottom: 8 }}>Sổ cái ví gần nhất ({p.recent_transactions.length})</h4>
                  {p.recent_transactions.length === 0 ? (
                    <p className="tb-muted">Chưa có bút toán ví.</p>
                  ) : (
                    <table className="tb-table">
                      <thead>
                        <tr>
                          <th>Loại</th>
                          <th>Số tiền</th>
                          <th>Thời gian</th>
                        </tr>
                      </thead>
                      <tbody>
                        {p.recent_transactions.slice(0, 8).map((t) => (
                          <tr key={t.id}>
                            <td>{t.type}</td>
                            <td className="tb-num">{formatMoney(t.amount)}</td>
                            <td className="tb-num">{formatDayTime(t.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <div>
                  <h4 style={{ marginTop: 0, marginBottom: 8 }}>Lượt quét gần nhất ({p.recent_scans.length})</h4>
                  {p.recent_scans.length === 0 ? (
                    <p className="tb-muted">Chưa có lượt quét nào.</p>
                  ) : (
                    <table className="tb-table">
                      <thead>
                        <tr>
                          <th>Tuyến</th>
                          <th>Cách</th>
                          <th>Giá</th>
                          <th>Giờ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {p.recent_scans.slice(0, 10).map((s) => (
                          <tr key={s.id}>
                            <td>{s.route_ref ? `Tuyến ${s.route_ref}` : "—"}</td>
                            <td>{s.method}</td>
                            <td className="tb-num">{s.fare_charged != null ? formatMoney(s.fare_charged) : "Chờ tính"}</td>
                            <td className="tb-num">{formatDayTime(s.scanned_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
