import React, { useState } from "react";
import type { AdminDevice } from "@ticketbus/api-client";
import { AlertBanner, Button, LoadError, PageHeader, StateView } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { deviceKindLabel } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { deviceName } from "../features/devices/devices";
import { ReasonFields, useReason } from "../features/devices/ReasonForm";
import { useDevice } from "../features/devices/useDevice";
import { errorText } from "../features/errors";
import { formatRecent, lowerFirst } from "../features/format";

const REVOKE_REASONS = ["Mất máy", "Nghi máy bị dùng sai", "Lý do khác"];

interface Props {
  deviceId: string;
  mode: "it" | "company";
  onNavigate: (path: string) => void;
}

export function DeviceRevokePage({ deviceId, mode, onNavigate }: Props) {
  const res = useDevice(deviceId, "ACTIVE");
  if (res.data) return <Revoke device={res.data} mode={mode} onNavigate={onNavigate} />;
  if (res.error) return <LoadError error={res.error} onRetry={() => void res.reload()} />;
  return <StateView kind="loading" />;
}

function Revoke({ device, mode, onNavigate }: Omit<Props, "deviceId"> & { device: AdminDevice }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const back = `/${mode}/devices`;
  const reason = useReason(REVOKE_REASONS);
  const [msg, setMsg] = useState<string | null>(null);

  async function handleRevoke(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.value) {
      return setMsg(
        reason.choice === "Lý do khác"
          ? "Chọn “Lý do khác” thì phải ghi rõ."
          : "Vui lòng chọn lý do thu hồi máy.",
      );
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.revokeAdminDevice(device.id, { reason: reason.value! });
        onNavigate(back);
      } catch (err) {
        setMsg(errorText(err, "Không thu hồi được máy."));
      }
    });
  }

  const used =
    device.last_user_name && device.last_used_at
      ? `${device.last_user_name} dùng gần nhất ${lowerFirst(formatRecent(device.last_used_at))}`
      : null;

  return (
    <section className="tb-page" aria-labelledby="ae8-title">
      <PageHeader
        id="ae8-title"
        title={`Thu hồi ${deviceName(device)}?`}
        subtitle={[deviceKindLabel(device.kind), device.attached_to || "kho chung", used]
          .filter(Boolean)
          .join(", ")}
      />

      <form onSubmit={handleRevoke}>
        <ReasonFields reason={reason} />
        <div className="tb-soft-box">
          <h2>Sau khi thu hồi</h2>
          <ul>
            <li>
              {mode === "it"
                ? "Máy không đăng nhập được nữa."
                : "Máy không đăng nhập được nữa, IT đơn vị nhận thông báo."}
            </li>
            <li>Máy đang mất mạng thì chỉ bị chặn khi có mạng lại.</li>
            <li>Lượt máy gửi lên sau đó được giữ lại để xem xét.</li>
          </ul>
        </div>

        <div className="tb-bottom">
          {msg ? <AlertBanner tone="error">{msg}</AlertBanner> : null}
          <div className="tb-action-bar">
            <div className="tb-action-group tb-action-group--end">
              <Button size="lg" variant="secondary" onClick={() => onNavigate(back)}>
                Hủy
              </Button>
              <Button type="submit" size="lg" variant="danger" disabled={busy || !reason.value}>
                {busy ? "Đang thu hồi..." : "Thu hồi máy ngay"}
              </Button>
            </div>
          </div>
        </div>
      </form>
    </section>
  );
}
