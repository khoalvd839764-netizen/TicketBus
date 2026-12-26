import React, { useState } from "react";
import { useAuth } from "../features/auth/AuthContext";
import { errorText } from "../features/errors";
import { AlertBanner } from "./AlertBanner";
import { Button } from "./Button";
import { FormField } from "./FormField";
import { Modal } from "./Modal";

/**
 * Nút + Modal "Xem đủ SĐT" dành riêng cho Quản lý Trung tâm (Vé và khách hàng - CENTER_CARE).
 * Bắt buộc nhập lý do và ghi Audit Log trên server qua POST /api/v1/admin/users/{user_id}/reveal-phone.
 */
export function RevealPhoneButton({
  userId,
  maskedPhone,
}: {
  userId?: string | null;
  maskedPhone?: string | null;
}) {
  const { api, adminMe } = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [revealed, setRevealed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const canReveal = Boolean(
    adminMe?.session.roles.some((r) => r.role === "MANAGER" && r.scope === "CENTER_CARE"),
  );

  if (!userId || !canReveal) {
    return null;
  }

  if (revealed) {
    return (
      <span
        className="tb-badge tb-badge--tot"
        style={{ fontWeight: 700, letterSpacing: "0.02em" }}
        title="Đã ghi nhật ký kiểm toán"
      >
        SĐT đầy đủ: {revealed}
      </span>
    );
  }

  async function onSubmit() {
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      setErr("Vui lòng nhập lý do rõ ràng (ít nhất 5 ký tự) để ghi nhật ký.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await api.revealAdminUserPhone(userId!, trimmed);
      setRevealed(res.phone);
      setOpen(false);
    } catch (e) {
      setErr(errorText(e, "Không thể xem số điện thoại đầy đủ."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Xem đủ SĐT
      </Button>
      {open ? (
        <Modal
          title="Xem đầy đủ số điện thoại khách"
          busy={busy}
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          <p className="tb-muted" style={{ marginBottom: 12 }}>
            Số đang hiển thị: <strong>{maskedPhone ?? "—"}</strong>. Mọi lần xem đầy đủ số điện
            thoại đều được ghi vào nhật ký kiểm toán (Audit Log).
          </p>
          {err ? (
            <div style={{ marginBottom: 12 }}>
              <AlertBanner tone="error">{err}</AlertBanner>
            </div>
          ) : null}
          <FormField label="Lý do xem số điện thoại *" id="reveal-phone-reason">
            <textarea
              id="reveal-phone-reason"
              className="tb-input"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Liên hệ xác minh khiếu nại trừ tiền sai số 102..."
            />
          </FormField>
          <div className="tb-action-bar" style={{ marginTop: 14, justifyContent: "flex-end" }}>
            <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
              Hủy
            </Button>
            <Button disabled={busy} onClick={() => void onSubmit()}>
              {busy ? "Đang xác nhận..." : "Xác nhận & ghi nhật ký"}
            </Button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
