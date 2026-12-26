import React, { useState } from "react";
import { Button } from "./Button";
import { Modal } from "./Modal";

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  requireReason?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

export function ConfirmModal({ open, ...props }: ConfirmModalProps) {
  return open ? <Dialog {...props} /> : null;
}

function Dialog({
  title,
  description,
  confirmLabel = "Xác nhận",
  danger = false,
  requireReason = false,
  busy = false,
  onCancel,
  onConfirm,
}: Omit<ConfirmModalProps, "open">) {
  const [reason, setReason] = useState("");
  const canConfirm = !busy && (!requireReason || reason.trim().length > 0);

  return (
    <Modal title={title} description={description} busy={busy} onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canConfirm) onConfirm(reason.trim());
        }}
      >
        {requireReason ? (
          <div className="tb-field">
            <label className="tb-label" htmlFor="tb-modal-reason">
              Lý do (bắt buộc)
            </label>
            <input
              id="tb-modal-reason"
              className="tb-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
            />
          </div>
        ) : null}
        <div className="tb-modal-actions">
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            Hủy
          </Button>
          <Button
            type="submit"
            variant={danger ? "danger-solid" : "primary"}
            disabled={!canConfirm}
          >
            {busy ? "Đang xử lý..." : confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
