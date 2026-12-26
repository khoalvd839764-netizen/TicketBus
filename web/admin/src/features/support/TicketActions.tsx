import React, { useCallback, useState } from "react";
import type { SupportDevice, SupportTicketAction, SupportTicketItem } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, ConfirmModal, LoadError, StateView } from "../../components";
import { useAuth } from "../auth/AuthContext";
import { deviceKindLabel, deviceStatusMeta, userStatusMeta } from "../auth/roles";
import { useAsyncAction } from "../auth/useAsyncAction";
import { errorText } from "../errors";
import { formatDateTime } from "../format";
import { useResource } from "../list/useResource";

const ROLE_LABELS: Record<string, string> = { CREW: "Nhân viên xe", CASHIER: "Thu ngân" };

/** AF2: IT xử lý ngay trong yêu cầu, không phải sang màn khác. */
export function TicketActions({ ticket }: { ticket: SupportTicketItem }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const res = useResource(useCallback(() => api.getAdminSupportTicket(ticket.id), [api, ticket.id]));
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [revoking, setRevoking] = useState<SupportDevice | null>(null);

  const detail = res.data;
  if (!detail) {
    return res.error ? (
      <LoadError error={res.error} onRetry={() => void res.reload()} />
    ) : (
      <StateView kind="loading" />
    );
  }
  const who = detail.requester;
  const devices = detail.related_devices ?? [];
  const active = detail.status === "IN_PROGRESS";

  async function act(body: SupportTicketAction, ok: string) {
    setMsg(null);
    await run(async () => {
      try {
        await api.runSupportTicketAction(ticket.id, body);
        setMsg({ tone: "ok", text: ok });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thực hiện được thao tác.") });
      }
      setRevoking(null);
    });
  }

  return (
    <div style={{ marginTop: 16 }}>
      {who ? (
        <>
          <p>
            {who.roles.map((r) => ROLE_LABELS[r] ?? r).join(", ")} · {who.phone_masked} ·{" "}
            <Badge tone={userStatusMeta(who.status, true).tone}>{userStatusMeta(who.status, true).label}</Badge>
          </p>
          <p className="tb-muted">
            Đăng nhập gần nhất:{" "}
            {who.last_login_at
              ? [formatDateTime(who.last_login_at), who.last_login_device].filter(Boolean).join(", ")
              : "chưa đăng nhập"}
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button
              variant="amber"
              disabled={busy || !active}
              onClick={() => void act({ action: "SEND_RESET_LINK" }, "Đã gửi link đặt lại mật khẩu.")}
            >
              Gửi link đặt lại mật khẩu
            </Button>
            {who.status === "LOCKED" ? (
              <Button
                variant="secondary"
                disabled={busy || !active}
                onClick={() => void act({ action: "UNLOCK" }, "Đã mở khóa tài khoản.")}
              >
                Mở khóa tài khoản
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <p className="tb-muted">Người gửi không thuộc nhóm tài khoản IT quản lý.</p>
      )}

      {devices.length ? (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {devices.map((d) => {
            const status = deviceStatusMeta(d.status);
            return (
              <li key={d.id} style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 8 }}>
                <span>
                  {d.name ?? d.pairing_code ?? "Máy chưa đặt tên"}{" "}
                  <span className="tb-muted">{deviceKindLabel(d.kind)}</span>
                </span>
                <Badge tone={status.tone}>{status.label}</Badge>
                {d.status === "PENDING" || d.status === "REJECTED" ? (
                  <Button
                    variant="secondary"
                    disabled={busy || !active}
                    onClick={() => void act({ action: "APPROVE_DEVICE", device_id: d.id }, "Đã duyệt máy.")}
                  >
                    Duyệt máy
                  </Button>
                ) : null}
                {d.status === "ACTIVE" ? (
                  <Button variant="danger" disabled={busy || !active} onClick={() => setRevoking(d)}>
                    Thu hồi máy
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {!active && detail.status !== "RESOLVED" ? <p className="tb-muted">Nhận yêu cầu rồi mới thao tác được.</p> : null}
      {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}

      <ConfirmModal
        open={revoking !== null}
        title="Thu hồi máy này?"
        description="Máy không đăng nhập được nữa. Ghi rõ lý do để lưu nhật ký."
        confirmLabel="Thu hồi máy"
        danger
        requireReason
        busy={busy}
        onCancel={() => setRevoking(null)}
        onConfirm={(reason) =>
          revoking && void act({ action: "REVOKE_DEVICE", device_id: revoking.id, reason }, "Đã thu hồi máy.")
        }
      />
    </div>
  );
}
