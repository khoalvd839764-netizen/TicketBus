import React, { useCallback, useState } from "react";
import type { AdminComplaintDetail, OpsReferralKind } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  FormField,
  Modal,
  MoneyInput,
  PageHeader,
  RevealPhoneButton,
  StateView,
} from "../components";
import { AttachmentGallery } from "../features/attachments/AttachmentGallery";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime, formatMoney } from "../features/format";
import { useResource } from "../features/list/useResource";

export interface ComplaintDetailPageProps {
  complaintId: string;
  onNavigate: (path: string) => void;
}

const REASON_VI: Record<string, string> = {
  DOUBLE_CHARGE: "Bị trừ hai lần",
  WRONG_FARE: "Sai giá hoặc thiếu ưu đãi",
  NO_EXIT_REFUND: "Đã xác nhận xuống nhưng chưa được hoàn",
  NOT_MY_TRIP: "Không đi chuyến này",
  OTHER: "Khác",
};

const FARE_RULE_VI: Record<string, string> = {
  BASE: "Giá lượt thường",
  FLAT: "Đồng giá",
  STOP_COUNT: "Giá bậc theo số trạm",
  ELDERLY: "Ưu đãi người cao tuổi",
  BASE_FARE: "Giá lượt thường",
  STOP_COUNT_MAX: "Giá tối đa tuyến theo trạm (chưa xác nhận xuống)",
  STOP_BAND: "Giá bậc theo số trạm",
  OFF_PEAK: "Giảm khung giờ thấp điểm",
  STUDENT: "Ưu đãi học sinh, sinh viên",
  ELDERLY_FLAT: "Ưu đãi người cao tuổi",
  CHILD_FLAT: "Giá trẻ em",
  AGE_FREE: "Miễn vé theo độ tuổi",
  PASS: "Dùng vé kỳ",
  TRANSFER: "Miễn phí chuyển tuyến",
  CAP_DAY: "Áp trần giá ngày",
  CAP_WEEK: "Áp trần giá tuần",
  CASH: "Vé lẻ tiền mặt",
  MANUAL_FREE: "Miễn vé thủ công",
  VEHICLE_TRANSFER: "Chuyển xe do sự cố",
};

const METHOD_VI: Record<string, string> = {
  QR: "Mã QR động",
  NFC: "Thẻ NFC",
  CCCD: "CCCD",
  CASH: "Tiền mặt",
  MANUAL_FREE: "Miễn vé thủ công",
  APP_GPS: "Xác nhận xuống qua GPS",
  COMPANION: "Người đi kèm",
  CHILD_QR: "Mã trẻ em",
};

const POS_EVENT_TYPE_VI: Record<string, string> = {
  SCAN: "Quét vé",
  TRIP_START: "Bắt đầu chuyến",
  TRIP_END: "Kết thúc chuyến",
};

const POS_EVENT_STATUS_VI: Record<string, string> = {
  ACCEPTED: "Đã nhận",
  REJECTED: "Bị từ chối",
  DUPLICATE: "Trùng mã sự kiện",
};

const REFERRAL_KIND_VI: Record<OpsReferralKind, string> = {
  FARE: "Bảng giá",
  STOP: "Trạm dừng",
  SCHEDULE: "Lịch chạy",
};

export function ComplaintDetailPage({ complaintId, onNavigate }: ComplaintDetailPageProps) {
  const { api } = useAuth();
  const res = useResource<AdminComplaintDetail>(
    useCallback(() => api.getAdminComplaint(complaintId), [api, complaintId]),
  );
  // B3: KHÔNG điền sẵn số tiền hoàn; người xử lý tự nhập sau khi xem đối chiếu
  const [refundAmount, setRefundAmount] = useState("");
  const [reply, setReply] = useState("");
  const [confirmRefundOpen, setConfirmRefundOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [refOpen, setRefOpen] = useState(false);
  const [refRouteId, setRefRouteId] = useState("");
  const [refKind, setRefKind] = useState<OpsReferralKind>("FARE");
  const [refNote, setRefNote] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { busy, run } = useAsyncAction();
  const loadAttachment = useCallback(
    (attachmentId: string) => api.getAdminComplaintAttachment(complaintId, attachmentId),
    [api, complaintId],
  );

  if (res.loading && !res.data) return <StateView kind="loading" />;
  if (res.error || !res.data) {
    return (
      <section className="tb-page">
        <StateView kind="error" message={errorText(res.error, "Không tìm thấy khiếu nại.")} />
        <div style={{ marginTop: 16 }}>
          <Button variant="secondary" onClick={() => onNavigate("/center/complaints")}>
            Quay lại
          </Button>
        </div>
      </section>
    );
  }

  const c = res.data;
  const amtNum = refundAmount.trim() ? Number(refundAmount) : 0;
  const exceedsLimit = amtNum > 0 && c.refunded_30d + amtNum > c.refund_approval_limit;
  const scanRoutes = Array.from(
    new Map(
      c.scans
        .filter((s) => s.route_id)
        .map((s) => [s.route_id!, { id: s.route_id!, ref: s.route_ref ?? "?", name: s.route_name ?? "" }]),
    ).values(),
  );
  const hasOpenReferral = (c.referrals ?? []).some((r) => r.status === "OPEN");

  async function resolve(decision: "ACCEPTED" | "REJECTED") {
    if (decision === "REJECTED" && !reply.trim()) {
      setMsg({ tone: "error", text: "Bắt buộc nhập lý do từ chối." });
      return;
    }
    if (decision === "ACCEPTED" && amtNum <= 0) {
      setMsg({ tone: "error", text: "Nhập số tiền hoàn lớn hơn 0." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        const updated = await api.resolveAdminComplaint(c.id, {
          decision,
          refund_amount: decision === "ACCEPTED" ? amtNum : undefined,
          reply: reply.trim() || undefined,
        });
        setRejectOpen(false);
        setConfirmRefundOpen(false);
        setMsg({
          tone: "ok",
          text:
            updated.status === "WAITING_ADMIN"
              ? "Đã chuyển Admin duyệt hoàn tiền (vượt ngưỡng 30 ngày)."
              : updated.status === "ACCEPTED"
                ? `Đã hoàn ${formatMoney(amtNum)} vào ví khách.`
                : "Đã từ chối khiếu nại và gửi thông báo khách.",
        });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể xử lý khiếu nại.") });
      }
    });
  }

  async function sendReferral() {
    const rid = refRouteId || scanRoutes[0]?.id || "";
    if (!rid) {
      setMsg({ tone: "error", text: "Không có tuyến gắn với lượt đi để chuyển Khai thác." });
      return;
    }
    if (!refNote.trim()) {
      setMsg({ tone: "error", text: "Bắt buộc nhập ghi chú gửi Khai thác." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.createOpsReferral(c.id, {
          route_id: rid,
          kind: refKind,
          note: refNote.trim(),
        });
        setRefOpen(false);
        setRefNote("");
        setMsg({ tone: "ok", text: "Đã chuyển yêu cầu xác minh sang Quản lý Khai thác." });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể chuyển sang Khai thác.") });
      }
    });
  }

  return (
    <section className="tb-page" aria-labelledby="complaint-detail-title">
      <PageHeader
        id="complaint-detail-title"
        title={`Khiếu nại #${c.number}`}
        subtitle={`${c.user_phone_masked} · gửi ${formatDayTime(c.created_at)}${c.due_at ? ` · hạn ${formatDayTime(c.due_at)}` : ""}`}
      >
        <Badge tone={c.status === "ACCEPTED" ? "tot" : c.status === "WAITING_ADMIN" ? "cho" : c.status === "REJECTED" ? "xau" : "trung-tinh"}>
          {c.status === "OPEN" ? "Mới" : c.status === "WAITING_ADMIN" ? "Chờ Admin duyệt" : c.status === "ACCEPTED" ? "Đã hoàn tiền" : "Từ chối"}
        </Badge>
        <RevealPhoneButton userId={c.user_id} maskedPhone={c.user_phone_masked} />
        {c.status === "OPEN" && scanRoutes.length > 0 && !hasOpenReferral ? (
          <Button
            variant="secondary"
            onClick={() => {
              setRefRouteId(scanRoutes[0]?.id ?? "");
              setRefOpen(true);
            }}
          >
            Chuyển Khai thác
          </Button>
        ) : null}
        <Button variant="secondary" onClick={() => onNavigate("/center/complaints")}>
          Quay lại
        </Button>
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {c.admin_returned ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone="warn">
            <strong>Admin trả lại khoản hoàn:</strong> {c.admin_reject_reason || "Admin yêu cầu xem xét lại."} — Bạn có thể điều chỉnh số tiền hoàn và gửi lại, hoặc tự từ chối kèm lý do gửi khách.
          </AlertBanner>
        </div>
      ) : null}

      <div className="tb-card" style={{ padding: 16, marginBottom: 20, display: "grid", gap: 6 }}>
        <div>
          <strong>Lý do khách chọn:</strong> {REASON_VI[c.reason] ?? c.reason}
        </div>
        <div>
          <strong>Mô tả của khách:</strong> {c.description || "Không có mô tả thêm."}
        </div>
        <AttachmentGallery attachments={c.attachments} loadBlob={loadAttachment} label="Ảnh minh chứng" />
      </div>

      {/* Lượt gốc + tính lại giá chỉ đọc */}
      <div className="tb-split-2" style={{ marginBottom: 20 }}>
        <div className="tb-card" style={{ padding: 20 }}>
          <h3 style={{ marginTop: 0, marginBottom: 12 }}>Lượt gốc và kết quả tính lại ({c.scans.length})</h3>
          {c.scans.map((s) => (
            <div key={s.scan_log_id} style={{ borderBottom: "1px solid var(--mau-duong-ke)", padding: "12px 0", display: "grid", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
                <strong>
                  Tuyến {s.route_ref ?? "?"} {s.direction === "BACK" ? "(chiều về)" : s.direction === "OUT" ? "(chiều đi)" : ""} · {METHOD_VI[s.method] ?? s.method}
                </strong>
                <span className="tb-num">{formatDayTime(s.scanned_at ?? "")}</span>
              </div>
              <div className="tb-muted" style={{ fontSize: 13 }}>
                Trạm lên: {s.stop_name || (s.stop_seq != null ? `Trạm #${s.stop_seq}` : "Không ghi nhận")}
                {s.exit_stop_name || s.exit_stop_seq != null
                  ? ` → Trạm xuống: ${s.exit_stop_name || `Trạm #${s.exit_stop_seq}`}`
                  : ""}
              </div>
              <div className="tb-muted" style={{ fontSize: 13 }}>
                Luật giá đã áp: {s.fare_rule ? (FARE_RULE_VI[s.fare_rule] ?? s.fare_rule) : "Không rõ"} · Đã hoàn trước: {formatMoney(s.complaint_refunded)} · Còn được hoàn: {formatMoney(s.refundable)}
              </div>
              <div
                style={{
                  background: "var(--mau-khoi-nen)",
                  borderRadius: 10,
                  padding: "8px 12px",
                  display: "grid",
                  gap: 4,
                  fontSize: 13,
                }}
              >
                {s.recalc_status === "OK" && s.recalculated_fare != null ? (
                  <>
                    <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                      <span>Đã trừ: <strong className="tb-num">{formatMoney(s.fare)}</strong></span>
                      <span>Tính lại: <strong className="tb-num">{formatMoney(s.recalculated_fare)}</strong></span>
                      <span>
                        Chênh:{" "}
                        <strong className="tb-num">
                          {s.recalc_diff != null ? formatMoney(s.recalc_diff) : "—"}
                        </strong>
                      </span>
                    </div>
                    <span className="tb-muted">
                      Luật tính lại: {s.recalculated_rule ? (FARE_RULE_VI[s.recalculated_rule] ?? s.recalculated_rule) : "—"} (gợi ý, không tự điền)
                    </span>
                  </>
                ) : (
                  <span className="tb-muted">
                    <strong>Không tính lại tự động được:</strong> {s.recalc_note || "Thiếu dữ liệu giá tại thời điểm lượt đi."}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="tb-summary-dark">
          <h3 style={{ marginTop: 0, marginBottom: 12 }}>Tổng hợp hoàn tiền</h3>
          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span>Tối đa có thể hoàn</span>
              <strong className="tb-num" style={{ fontSize: 20 }}>
                {formatMoney(c.total_refundable)}
              </strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span>Đã hoàn 30 ngày</span>
              <strong className="tb-num">{formatMoney(c.refunded_30d)}</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span>Ngưỡng tự duyệt</span>
              <strong className="tb-num">{formatMoney(c.refund_approval_limit)}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Trao đổi với Khai thác (B5) */}
      {(c.referrals ?? []).length > 0 ? (
        <div className="tb-card" style={{ padding: 16, marginBottom: 20 }}>
          <h3 style={{ marginTop: 0, marginBottom: 10 }}>Xác minh từ Khai thác</h3>
          {(c.referrals ?? []).map((rf) => (
            <div key={rf.id} style={{ borderBottom: "1px solid var(--mau-duong-ke)", padding: "8px 0", display: "grid", gap: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <strong>
                  Tuyến {rf.route_ref} · {REFERRAL_KIND_VI[rf.kind]}
                </strong>
                <Badge tone={rf.status === "ANSWERED" ? "tot" : "cho"}>
                  {rf.status === "ANSWERED" ? "Khai thác đã trả lời" : "Chờ Khai thác trả lời"}
                </Badge>
              </div>
              <div className="tb-muted">Ghi chú gửi sang: {rf.note}</div>
              {rf.answer ? (
                <div>
                  <strong>Câu trả lời của Khai thác:</strong> {rf.answer}
                  {rf.answered_by_name ? ` (${rf.answered_by_name})` : ""}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {c.status === "OPEN" ? (
        <>
          {amtNum > 0 ? (
            <div style={{ marginBottom: 16 }}>
              <AlertBanner tone={exceedsLimit ? "warn" : "ok"}>
                {exceedsLimit
                  ? `Tổng hoàn 30 ngày (${formatMoney(c.refunded_30d + amtNum)}) vượt ngưỡng ${formatMoney(c.refund_approval_limit)} — sẽ chuyển Admin duyệt (chưa ghi sổ cái).`
                  : `Trong ngưỡng duyệt tự động (${formatMoney(c.refund_approval_limit)}).`}
              </AlertBanner>
            </div>
          ) : null}
          <div className="tb-form-grid-2" style={{ marginBottom: 20 }}>
            <FormField id="ac3-amt" label="Số tiền hoàn (tự nhập sau khi đối chiếu)">
              <MoneyInput
                id="ac3-amt"
                className="tb-input"
                value={refundAmount}
                placeholder="Nhập số tiền hoàn..."
                onChange={setRefundAmount}
              />
            </FormField>
            <FormField id="ac3-reply" label="Trả lời khách">
              <input
                id="ac3-reply"
                className="tb-input"
                value={reply}
                placeholder="Ghi chú gửi tới khách hàng..."
                onChange={(e) => setReply(e.target.value)}
              />
            </FormField>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, flexWrap: "wrap" }}>
            <Button variant="secondary" disabled={busy} onClick={() => setRejectOpen(true)}>
              Từ chối, ghi lý do
            </Button>
            <Button variant="primary" disabled={busy || amtNum <= 0} onClick={() => setConfirmRefundOpen(true)}>
              {exceedsLimit ? `Gửi Admin duyệt hoàn ${formatMoney(amtNum)}` : `Hoàn ${amtNum > 0 ? formatMoney(amtNum) : "tiền"}`}
            </Button>
          </div>
        </>
      ) : null}

      {/* Lượt cùng ngày dạng bảng (B3) */}
      {c.same_day_scans.length > 0 ? (
        <div className="tb-card" style={{ padding: 16, marginTop: 24 }}>
          <h3 style={{ marginTop: 0, marginBottom: 10 }}>Các lượt cùng ngày ({c.same_day_scans.length})</h3>
          <div className="tb-table-wrap">
            <table className="tb-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Chiều quét</th>
                  <th>Tuyến</th>
                  <th>Cách quét</th>
                  <th>Luật giá</th>
                  <th style={{ textAlign: "right" }}>Đã trừ</th>
                </tr>
              </thead>
              <tbody>
                {c.same_day_scans.map((s) => (
                  <tr key={s.scan_log_id}>
                    <td className="tb-num">{formatDayTime(s.scanned_at)}</td>
                    <td>{s.tap === "OFF" ? "Xuống xe" : "Lên xe"}</td>
                    <td>{s.route_ref ? `Tuyến ${s.route_ref}` : "—"}</td>
                    <td>{METHOD_VI[s.method] ?? s.method}</td>
                    <td>{s.fare_rule ? (FARE_RULE_VI[s.fare_rule] ?? s.fare_rule) : "—"}</td>
                    <td className="tb-num" style={{ textAlign: "right" }}>{formatMoney(s.fare)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Sự kiện POS tiếng Việt (B3) */}
      {c.pos_events.length > 0 ? (
        <div className="tb-card" style={{ padding: 16, marginTop: 16 }}>
          <h3 style={{ marginTop: 0, marginBottom: 10 }}>Sự kiện máy POS liên quan ({c.pos_events.length})</h3>
          <div className="tb-table-wrap">
            <table className="tb-table">
              <thead>
                <tr>
                  <th>Thứ tự</th>
                  <th>Loại sự kiện</th>
                  <th>Thời điểm</th>
                  <th>Kết quả xử lý</th>
                </tr>
              </thead>
              <tbody>
                {c.pos_events.map((ev) => (
                  <tr key={ev.event_id}>
                    <td className="tb-num">#{ev.seq}</td>
                    <td>{POS_EVENT_TYPE_VI[ev.event_type] ?? ev.event_type}</td>
                    <td className="tb-num">{ev.occurred_at ? formatDayTime(ev.occurred_at) : "—"}</td>
                    <td>
                      {POS_EVENT_STATUS_VI[ev.status] ?? ev.status}
                      {ev.reject_code ? ` (${ev.reject_code})` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {confirmRefundOpen ? (
        <Modal
          title={`Xác nhận hoàn ${formatMoney(amtNum)}`}
          description={
            exceedsLimit
              ? `Số tiền hoàn ${formatMoney(amtNum)} cho khiếu nại #${c.number} vượt ngưỡng duyệt tự động và sẽ được gửi lên Admin duyệt.`
              : `Số tiền ${formatMoney(amtNum)} sẽ được ghi hoàn ngay vào ví của khách cho khiếu nại #${c.number} (trừ vào nợ trước nếu có).`
          }
          busy={busy}
          onClose={() => setConfirmRefundOpen(false)}
        >
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setConfirmRefundOpen(false)}>
              Hủy
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void resolve("ACCEPTED")}>
              {busy ? "Đang xử lý..." : `Xác nhận hoàn ${formatMoney(amtNum)}`}
            </Button>
          </div>
        </Modal>
      ) : null}

      {rejectOpen ? (
        <Modal title={`Từ chối khiếu nại #${c.number}`} busy={busy} onClose={() => setRejectOpen(false)}>
          <FormField id="ac3-reject-reply" label="Lý do từ chối, bắt buộc">
            <input id="ac3-reject-reply" className="tb-input" value={reply} onChange={(e) => setReply(e.target.value)} />
          </FormField>
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setRejectOpen(false)}>
              Hủy
            </Button>
            <Button disabled={busy || !reply.trim()} onClick={() => void resolve("REJECTED")}>
              Xác nhận từ chối
            </Button>
          </div>
        </Modal>
      ) : null}

      {refOpen ? (
        <Modal
          title={`Chuyển Khai thác — Khiếu nại #${c.number}`}
          description="Chỉ gửi số khiếu nại, tuyến, loại và ghi chú kỹ thuật. Không ghi tên khách, số điện thoại hay số CCCD."
          busy={busy}
          onClose={() => setRefOpen(false)}
        >
          <div style={{ display: "grid", gap: 12 }}>
            <FormField id="ref-route" label="Tuyến cần xác minh">
              <select
                id="ref-route"
                className="tb-select"
                value={refRouteId}
                onChange={(e) => setRefRouteId(e.target.value)}
              >
                {scanRoutes.map((r) => (
                  <option key={r.id} value={r.id}>
                    Tuyến {r.ref} {r.name ? `— ${r.name}` : ""}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="ref-kind" label="Nội dung cần kiểm tra">
              <select
                id="ref-kind"
                className="tb-select"
                value={refKind}
                onChange={(e) => setRefKind(e.target.value as OpsReferralKind)}
              >
                <option value="FARE">Bảng giá</option>
                <option value="STOP">Trạm dừng</option>
                <option value="SCHEDULE">Lịch chạy</option>
              </select>
            </FormField>
            <FormField id="ref-note" label="Ghi chú gửi Khai thác (không ghi tên khách hoặc số điện thoại)">
              <textarea
                id="ref-note"
                className="tb-input"
                rows={3}
                value={refNote}
                onChange={(e) => setRefNote(e.target.value)}
                placeholder="Ví dụ: Kiểm tra lại bậc số trạm đoạn từ trạm 3 tới trạm 12 trên tuyến ngày hôm qua..."
              />
            </FormField>
          </div>
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setRefOpen(false)}>
              Hủy
            </Button>
            <Button variant="primary" disabled={busy || !refNote.trim()} onClick={() => void sendReferral()}>
              {busy ? "Đang gửi..." : "Gửi Khai thác"}
            </Button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
