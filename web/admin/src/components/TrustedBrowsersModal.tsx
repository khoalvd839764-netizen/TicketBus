import React, { useEffect, useState } from "react";
import { useAuth } from "../features/auth/AuthContext";
import { errorText } from "../features/errors";
import { AlertBanner } from "./AlertBanner";
import { Button } from "./Button";
import { ConfirmModal } from "./ConfirmModal";
import { Modal } from "./Modal";

export function TrustedBrowsersModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { api } = useAuth();
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setMsg(null);
    setConfirmOpen(false);
    void api
      .getTrustedBrowsersCount()
      .then((res) => {
        if (active) setCount(res.count);
      })
      .catch((err) => {
        if (active) {
          setCount(null);
          setMsg({
            tone: "error",
            text: errorText(err, "Không tải được số trình duyệt đang nhớ."),
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, open]);

  if (!open) return null;

  async function handleForgetAll() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.forgetTrustedBrowsers();
      setCount(0);
      setConfirmOpen(false);
      setMsg({
        tone: "ok",
        text:
          res.revoked_count > 0
            ? `Đã quên ${res.revoked_count} trình duyệt đã nhớ. Lần đăng nhập sau sẽ yêu cầu mã xác nhận.`
            : "Không còn trình duyệt nào đang được nhớ.",
      });
    } catch (err) {
      setConfirmOpen(false);
      setMsg({
        tone: "error",
        text: errorText(err, "Không xóa được danh sách trình duyệt đã nhớ."),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!confirmOpen ? (
        <Modal
          title="Trình duyệt đã nhớ"
          description="Quản lý các trình duyệt được bỏ qua mã xác nhận trong 30 ngày cho riêng tài khoản của bạn."
          busy={busy}
          onClose={onClose}
        >
          <p aria-live="polite">
            {loading
              ? "Đang kiểm tra..."
              : count === null
                ? "Chưa xác định được số trình duyệt đang nhớ."
                : count > 0
                  ? `Đang nhớ ${count} trình duyệt.`
                  : "Chưa có trình duyệt nào đang được nhớ."}
          </p>
          {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}
          <div className="tb-modal-actions">
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Đóng
            </Button>
            <Button
              variant="danger-solid"
              disabled={busy || loading || count === null || count === 0}
              onClick={() => setConfirmOpen(true)}
            >
              Quên mọi trình duyệt đã nhớ
            </Button>
          </div>
        </Modal>
      ) : null}
      <ConfirmModal
        open={confirmOpen}
        title="Quên mọi trình duyệt đã nhớ?"
        description="Mọi trình duyệt đang nhớ tài khoản này sẽ phải nhập lại mã xác nhận ở lần đăng nhập sau. Phiên làm việc hiện tại không bị đăng xuất."
        confirmLabel="Quên tất cả"
        danger
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleForgetAll()}
      />
    </>
  );
}
