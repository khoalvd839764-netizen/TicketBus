import React, { useCallback, useState } from "react";
import type { AdminComplaintDetail } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  FormField,
  Modal,
  PageHeader,
  RevealPhoneButton,
  StateView,
  MoneyInput,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime } from "../features/format";
import { useResource } from "../features/list/useResource";

export interface ComplaintDetailPageProps {
  complaintId: string;
  onNavigate: (path: string) => void;
}

export function ComplaintDetailPage({ complaintId, onNavigate }: ComplaintDetailPageProps) {
  const { api } = useAuth();
  const res = useResource<AdminComplaintDetail>(
    useCallback(() => api.getAdminComplaint(complaintId), [api, complaintId]),
  );
  const [refundAmount, setRefundAmount] = useState("");
  const [reply, setReply] = useState("");
  const [rejectOpen, setRejectOpen] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { busy, run } = useAsyncAction();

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
  const amtNum = Number(refundAmount || c.total_refundable);
  const exceedsLimit = c.refunded_30d + amtNum > c.refund_approval_limit;

  async function resolve(decision: "ACCEPTED" | "REJECTED") {
    if (decision === "REJECTED" && !reply.trim()) {
      setMsg({ tone: "error", text: "Bắt buộc nhập lý do từ chối." });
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
        setMsg({
          tone: "ok",
          text:
            updated.status === "WAITING_ADMIN"
              ? "Đã chuyển Admin duyệt hoàn tiền (vượt ngưỡng 30 ngày)."
              : updated.status === "ACCEPTED"
                ? `Đã hoàn ${amtNum.toLocaleString("vi-VN")}đ vào ví khách.`
                : "Đã từ chối khiếu nại và gửi thông báo khách.",
        });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể xử lý khiếu nại.") });
      }
    });
  }

  return (
    <section className="tb-page" aria-labelledby="ac3-title">
      <PageHeader
        id="ac3-title"
        title={`Khiếu nại #${c.number}`}
        subtitle={`${c.user_phone_masked} · gửi ${formatDayTime(c.created_at)}`}
      >
        <Badge tone={c.status === "ACCEPTED" ? "tot" : c.status === "WAITING_ADMIN" ? "cho" : c.status === "REJECTED" ? "xau" : "trung-tinh"}>
          {c.status === "OPEN" ? "Mới" : c.status === "WAITING_ADMIN" ? "Chờ Admin duyệt" : c.status === "ACCEPTED" ? "Đã hoàn tiền" : "Từ chối"}
        </Badge>
        <RevealPhoneButton userId={c.user_id} maskedPhone={c.user_phone_masked} />
        <Button variant="secondary" onClick={() => onNavigate("/center/complaints")}>
          Quay lại
        </Button>
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      <div style={{ background: "var(--mau-trang-nga)", borderRadius: 16, padding: 16, border: "1px solid var(--mau-duong-ke)", marginBottom: 20 }}>
        <strong>Mô tả của khách:</strong> {c.description || "Không có mô tả thêm."}
      </div>

      {/* So sánh lượt gốc vs có thể hoàn theo AC3.webp */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 20 }}>
        <div style={{ background: "var(--mau-khoi-nen)", borderRadius: 20, padding: 24 }}>
          <h3 style={{ marginBottom: 12 }}>Lượt gốc ({c.scans.length})</h3>
          {c.scans.map((s) => (
            <div key={s.scan_log_id} style={{ borderBottom: "1px solid var(--mau-duong-ke)", padding: "10px 0", display: "grid", gap: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <strong>Tuyến {s.route_ref ?? "?"} · {s.method}</strong>
                <span className="tb-num">{s.fare.toLocaleString("vi-VN")}đ</span>
              </div>
              <span className="tb-muted">
                {s.scanned_at ? formatDayTime(s.scanned_at) : ""} · Đã hoàn trước: {s.complaint_refunded.toLocaleString("vi-VN")}đ · Còn được hoàn: {s.refundable.toLocaleString("vi-VN")}đ
              </span>
            </div>
          ))}
        </div>

        <div
          style={{
            background: "var(--mau-xanh-dong-co)",
            color: "var(--mau-trang-nga)",
            border: "1.5px solid var(--mau-vang-dong)",
            borderRadius: 20,
            padding: 24,
          }}
        >
          <h3 style={{ marginBottom: 12, color: "var(--mau-vang-dong)" }}>Tổng hợp hoàn tiền</h3>
          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span>Tối đa có thể hoàn</span>
              <strong className="tb-num" style={{ fontSize: 20, color: "var(--mau-vang-dong)" }}>
                {c.total_refundable.toLocaleString("vi-VN")}đ
              </strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span>Đã hoàn 30 ngày</span>
              <strong className="tb-num">{c.refunded_30d.toLocaleString("vi-VN")}đ</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span>Ngưỡng tự duyệt</span>
              <strong className="tb-num">{c.refund_approval_limit.toLocaleString("vi-VN")}đ</strong>
            </div>
          </div>
        </div>
      </div>

      {c.status === "OPEN" ? (
        <>
          <div style={{ marginBottom: 16 }}>
            <AlertBanner tone={exceedsLimit ? "warn" : "ok"}>
              {exceedsLimit
                ? `Tổng hoàn 30 ngày (${(c.refunded_30d + amtNum).toLocaleString("vi-VN")}đ) vượt ngưỡng ${c.refund_approval_limit.toLocaleString("vi-VN")}đ — sẽ chuyển Admin duyệt (chưa ghi sổ cái).`
                : `Trong ngưỡng duyệt tự động (${c.refund_approval_limit.toLocaleString("vi-VN")}đ).`}
            </AlertBanner>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "240px 1fr", gap: 16, marginBottom: 20 }}>
            <FormField id="ac3-amt" label="Số tiền hoàn">
              <MoneyInput
                id="ac3-amt"
                className="tb-input"
                value={refundAmount}
                placeholder={String(c.total_refundable)}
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
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12 }}>
            <Button variant="secondary" disabled={busy} onClick={() => setRejectOpen(true)}>
              Từ chối, ghi lý do
            </Button>
            <Button variant="primary" disabled={busy || amtNum <= 0} onClick={() => void resolve("ACCEPTED")}>
              {exceedsLimit ? `Gửi Admin duyệt hoàn ${amtNum.toLocaleString("vi-VN")}đ` : `Hoàn ${amtNum.toLocaleString("vi-VN")}đ`}
            </Button>
          </div>
        </>
      ) : null}

      {c.same_day_scans.length > 0 ? (
        <div style={{ marginTop: 28 }}>
          <h3 style={{ marginBottom: 8 }}>Các lượt cùng ngày ({c.same_day_scans.length})</h3>
          <p className="tb-muted">
            {c.same_day_scans.map((s) => `${s.tap} tuyến ${s.route_ref ?? "?"} (${s.fare.toLocaleString("vi-VN")}đ)`).join(" · ")}
          </p>
        </div>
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
    </section>
  );
}
