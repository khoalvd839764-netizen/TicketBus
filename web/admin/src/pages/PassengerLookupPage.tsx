import React, { useState } from "react";
import {
  AlertBanner,
  Badge,
  Button,
  FormField,
  PageHeader,
  RevealPhoneButton,
  StateView,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime, formatMoney } from "../features/format";

type LookupReason = "COMPLAINT" | "CARD" | "DEBT" | "CONCESSION" | "REVIEW_FLAG";
type SearchItem = Awaited<ReturnType<ReturnType<typeof useAuth>["api"]["lookupCenterPassengers"]>>["items"][number];
type PassengerDetail = Awaited<ReturnType<ReturnType<typeof useAuth>["api"]["getCenterPassengerDetail"]>>;

const REASONS: Array<{ value: LookupReason; label: string }> = [
  { value: "COMPLAINT", label: "Xử lý khiếu nại (mở lịch sử đi lại)" },
  { value: "REVIEW_FLAG", label: "Xem xét lượt nghi vấn (mở lịch sử đi lại)" },
  { value: "CARD", label: "Hỗ trợ thẻ NFC" },
  { value: "DEBT", label: "Kiểm tra công nợ ví" },
  { value: "CONCESSION", label: "Duyệt hồ sơ ưu đãi" },
];

const USER_STATUS_VI: Record<string, string> = {
  ACTIVE: "Đang hoạt động",
  LOCKED: "Đã khóa",
  PENDING: "Chờ xác nhận",
  DELETED: "Đã đóng",
};

const CARD_TYPE_VI: Record<string, string> = {
  STANDARD: "Thẻ thường",
  CONCESSION: "Thẻ ưu đãi",
};

const CARD_STATUS_VI: Record<string, string> = {
  ACTIVE: "Đang dùng",
  LOCKED: "Đang khóa",
  RETURNED: "Đã trả thẻ",
};

const TX_TYPE_VI: Record<string, string> = {
  TOPUP: "Nạp tiền vào ví",
  FARE: "Trừ tiền vé",
  DEBT: "Ghi nợ lượt đi",
  DEBT_REPAY: "Trả nợ ví",
  FARE_ADJUST_REFUND: "Hoàn chênh xuống xe",
  FARE_ADJUST_CHARGE: "Thu bổ sung tính lại",
  COMPLAINT_REFUND: "Hoàn tiền khiếu nại",
  CARD_DEPOSIT: "Thu cọc thẻ",
  CARD_DEPOSIT_REFUND: "Hoàn cọc trả thẻ",
  PASS_PURCHASE: "Mua vé kỳ",
  PASS_REFUND: "Hoàn hủy vé kỳ",
};

const METHOD_VI: Record<string, string> = {
  QR: "Mã QR động",
  NFC: "Thẻ NFC",
  CCCD: "CCCD",
  CASH: "Tiền mặt",
  MANUAL_FREE: "Miễn vé thủ công",
  APP_GPS: "Xác nhận xuống GPS",
  COMPANION: "Người đi kèm",
  CHILD_QR: "Mã trẻ em",
};

/** B4: Tra cứu khách 2 bước bắt buộc có lý do; lịch sử đi lại chỉ mở với khiếu nại hoặc lượt nghi vấn. */
export function PassengerLookupPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [reason, setReason] = useState<"" | LookupReason>("");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchItem[] | null>(null);
  const [detail, setDetail] = useState<PassengerDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function onSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!reason) {
      setErr("Bắt buộc chọn lý do tra cứu trước khi tìm.");
      return;
    }
    const term = q.trim();
    if (term.length < 2) {
      setErr("Nhập đủ số điện thoại, tên, hoặc 4 số cuối thẻ.");
      return;
    }
    setErr(null);
    setDetail(null);
    await run(async () => {
      try {
        const res = await api.lookupCenterPassengers(term, reason);
        setResults(res.items);
      } catch (error) {
        setErr(errorText(error, "Không thể tra cứu thông tin khách hàng."));
      }
    });
  }

  async function openDetail(userId: string) {
    if (!reason) return;
    setErr(null);
    await run(async () => {
      try {
        const d = await api.getCenterPassengerDetail(userId, reason);
        setDetail(d);
      } catch (error) {
        setErr(errorText(error, "Không thể mở chi tiết khách hàng."));
      }
    });
  }

  return (
    <section className="tb-page" aria-labelledby="pax-lookup-title">
      <PageHeader
        id="pax-lookup-title"
        title="Tra cứu khách hàng"
        subtitle="Bắt buộc chọn lý do; mọi lần tra cứu đều ghi nhật ký kiểm toán"
      />

      <form onSubmit={(e) => void onSearch(e)} className="tb-card" style={{ padding: 16, marginBottom: 18 }}>
        <div className="tb-form-grid-3" style={{ alignItems: "end" }}>
          <FormField id="pax-reason" label="Lý do tra cứu (bắt buộc)">
            <select
              id="pax-reason"
              className="tb-select"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value as "" | LookupReason);
                setDetail(null);
              }}
            >
              <option value="">— Chọn lý do —</option>
              {REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField id="pax-q" label="Số điện thoại, tên hoặc 4 số cuối thẻ">
            <input
              id="pax-q"
              type="search"
              className="tb-input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Nhập số điện thoại, tên hoặc 4 số cuối thẻ"
            />
          </FormField>
          <div>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Đang tìm..." : "Tìm khách"}
            </Button>
          </div>
        </div>
      </form>

      {err ? (
        <div style={{ marginBottom: 14 }}>
          <AlertBanner tone="error">{err}</AlertBanner>
        </div>
      ) : null}

      {results === null ? (
        <StateView
          kind="empty"
          title="Chọn lý do và nhập thông tin để tìm khách"
          message="Mọi lần tra cứu đều được ghi nhật ký kiểm toán."
        />
      ) : results.length === 0 ? (
        <StateView kind="empty" title="Không tìm thấy khách hàng phù hợp" />
      ) : !detail ? (
        <div className="tb-card" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0, marginBottom: 10 }}>Kết quả tìm ({results.length}) — chọn một khách để xem chi tiết</h3>
          <div className="tb-table-wrap">
            <table className="tb-table">
              <thead>
                <tr>
                  <th>Tên rút gọn</th>
                  <th>Số điện thoại</th>
                  <th>Trạng thái</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.user_id}>
                    <td><strong>{r.short_name}</strong></td>
                    <td className="tb-num">{r.phone_masked}</td>
                    <td>
                      <Badge tone={r.status === "ACTIVE" ? "tot" : "xau"}>
                        {USER_STATUS_VI[r.status] ?? r.status}
                      </Badge>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <Button size="table" variant="primary" disabled={busy} onClick={() => void openDetail(r.user_id)}>
                        Mở chi tiết
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="tb-card" style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
            <div>
              <h3 style={{ margin: 0 }}>{detail.full_name || detail.short_name}</h3>
              <div className="tb-muted" style={{ marginTop: 4 }}>
                SĐT: <strong>{detail.phone_masked}</strong> ·{" "}
                <Badge tone={detail.status === "ACTIVE" ? "tot" : "xau"}>
                  {USER_STATUS_VI[detail.status] ?? detail.status}
                </Badge>
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <RevealPhoneButton userId={detail.user_id} maskedPhone={detail.phone_masked} />
              <Badge tone="tot">Ví: {formatMoney(detail.wallet_balance)}</Badge>
              {detail.debt_balance > 0 ? <Badge tone="xau">Nợ: {formatMoney(detail.debt_balance)}</Badge> : null}
              <Button size="table" variant="secondary" onClick={() => setDetail(null)}>
                Quay lại danh sách
              </Button>
            </div>
          </div>

          <div className="tb-split-2">
            <div>
              <h4 style={{ marginTop: 0, marginBottom: 8 }}>Thẻ NFC ({detail.cards.length})</h4>
              {detail.cards.length === 0 ? (
                <p className="tb-muted">Không có thẻ vật lý.</p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
                  {detail.cards.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="tb-link-btn"
                        onClick={() => onNavigate(`/center/cards/${c.id}`)}
                      >
                        Thẻ ••••{c.uid_suffix}
                      </button>{" "}
                      ({CARD_TYPE_VI[c.card_type] ?? c.card_type} · {CARD_STATUS_VI[c.status] ?? c.status})
                    </li>
                  ))}
                </ul>
              )}

              <h4 style={{ marginTop: 16, marginBottom: 8 }}>Sổ cái ví gần nhất ({detail.recent_transactions.length})</h4>
              {detail.recent_transactions.length === 0 ? (
                <p className="tb-muted">Chưa có bút toán ví.</p>
              ) : (
                <div className="tb-table-wrap">
                  <table className="tb-table">
                    <thead>
                      <tr>
                        <th>Loại bút toán</th>
                        <th style={{ textAlign: "right" }}>Số tiền</th>
                        <th>Thời gian</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.recent_transactions.slice(0, 10).map((t) => (
                        <tr key={t.id}>
                          <td>{TX_TYPE_VI[t.type] ?? t.type}</td>
                          <td className="tb-num" style={{ textAlign: "right" }}>{formatMoney(t.amount)}</td>
                          <td className="tb-num">{formatDayTime(t.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div>
              <h4 style={{ marginTop: 0, marginBottom: 8 }}>Lịch sử đi lại</h4>
              {!detail.history_allowed || detail.recent_scans === null ? (
                <AlertBanner tone="info">
                  Lịch sử đi lại chỉ mở khi tra cứu với lý do <strong>Khiếu nại</strong> hoặc <strong>Lượt nghi vấn</strong>.
                </AlertBanner>
              ) : detail.recent_scans.length === 0 ? (
                <p className="tb-muted">Chưa có lượt đi nào.</p>
              ) : (
                <div className="tb-table-wrap">
                  <table className="tb-table">
                    <thead>
                      <tr>
                        <th>Tuyến</th>
                        <th>Cách quét</th>
                        <th style={{ textAlign: "right" }}>Giá</th>
                        <th>Thời gian</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.recent_scans.slice(0, 10).map((s) => (
                        <tr key={s.id}>
                          <td>{s.route_ref ? `Tuyến ${s.route_ref}` : "—"}</td>
                          <td>{METHOD_VI[s.method] ?? s.method}</td>
                          <td className="tb-num" style={{ textAlign: "right" }}>
                            {s.fare_charged != null ? formatMoney(s.fare_charged) : "Chờ tính"}
                          </td>
                          <td className="tb-num">{formatDayTime(s.scanned_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
