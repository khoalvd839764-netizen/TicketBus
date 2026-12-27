import React, { useState } from "react";
import type { AdminDevice } from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  ConfirmModal,
  FormField,
  LoadError,
  PageHeader,
  StateView,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { deviceKindLabel } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { shiftText, suggestName } from "../features/devices/devices";
import { ReasonFields, useReason } from "../features/devices/ReasonForm";
import { useDevice } from "../features/devices/useDevice";
import { errorText } from "../features/errors";
import { formatPairing, formatRecent, formatTime, lowerFirst } from "../features/format";

const EMERGENCY_REASONS = ["IT đơn vị chưa tới, ca sắp chạy", "Máy cũ hỏng giữa ca", "Lý do khác"];

interface Props {
  deviceId: string;
  mode: "it" | "company";
  onNavigate: (path: string) => void;
}

export function DeviceApprovePage({ deviceId, mode, onNavigate }: Props) {
  const res = useDevice(deviceId, "PENDING");
  if (res.data) return <Approve device={res.data} mode={mode} onNavigate={onNavigate} />;
  if (res.error) return <LoadError error={res.error} onRetry={() => void res.reload()} />;
  return <StateView kind="loading" />;
}

function Approve({ device, mode, onNavigate }: Omit<Props, "deviceId"> & { device: AdminDevice }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const back = `/${mode}/devices`;
  const [name, setName] = useState(() => suggestName(device));
  const reason = useReason(EMERGENCY_REASONS);
  const [msg, setMsg] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const code = formatPairing(device.pairing_code);
  const emergency = mode === "company";

  async function handleApprove(e: React.FormEvent) {
    e.preventDefault();
    if (emergency && !reason.value) return setMsg("Chọn “Lý do khác” thì phải ghi rõ.");
    setMsg(null);
    await run(async () => {
      try {
        const res = await api.approveAdminDevices({
          items: [{ device_id: device.id, name: name.trim() }],
          emergency_reason: emergency ? reason.value! : undefined,
        });
        const item = res.results[0];
        if (item && !item.ok) {
          setMsg(errorText({ problem: { code: item.error_code } }, "Không duyệt được máy này."));
          return;
        }
        onNavigate(back);
      } catch (err) {
        setMsg(errorText(err, "Không duyệt được máy."));
      }
    });
  }

  async function reject(text: string) {
    await run(async () => {
      try {
        await api.rejectAdminDevice(device.id, { reason: text });
        onNavigate(back);
      } catch (err) {
        setMsg(errorText(err, "Không từ chối được máy."));
        setRejectOpen(false);
      }
    });
  }

  const who = device.last_user_name ?? "Nhân viên";
  const shift = shiftText(device.requested_shift);
  const subtitle = emergency
    ? [
        deviceKindLabel(device.kind),
        `${who} đăng nhập lúc ${formatTime(device.enrolled_at)}`,
        shift,
      ]
        .filter(Boolean)
        .join(", ")
    : `${who} đăng nhập lần đầu ${lowerFirst(formatRecent(device.enrolled_at))}`;

  return (
    <section className="tb-page" aria-labelledby="approve-title">
      <PageHeader
        id="approve-title"
        title={emergency ? `Duyệt khẩn cấp máy ${code}?` : `Duyệt máy mới ${code}`}
        subtitle={subtitle}
      >
        {!emergency ? (
          <Button variant="secondary" onClick={() => onNavigate(back)}>
            Quay lại
          </Button>
        ) : null}
      </PageHeader>

      <form onSubmit={handleApprove}>
        {emergency ? (
          <>
            <ReasonFields reason={reason} />
            <div className="tb-soft-box">
              <h2>Trước khi duyệt</h2>
              <ul>
                <li>Đối chiếu mã {code} với màn hình của máy thật.</li>
                <li>Máy vào ca ngay sau khi duyệt.</li>
                <li>IT đơn vị nhận thông báo và xem lại máy này.</li>
              </ul>
            </div>
          </>
        ) : (
          <>
            <div className="tb-table-wrap">
              <table className="tb-table tb-table--kv">
                <caption className="tb-sr-only">Thông tin máy chờ duyệt</caption>
                <colgroup>
                  <col style={{ width: "58%" }} />
                  <col />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">Mục</th>
                    <th scope="col">Nội dung</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["Loại máy", deviceKindLabel(device.kind)],
                    ["Người đăng nhập đầu tiên", [who, shift].filter(Boolean).join(", ")],
                    ["Mã trên màn hình máy", code],
                  ].map(([label, value]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      <td>
                        <strong>{value}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="tb-form-row tb-bottom">
              <FormField id="dev-name" label="Tên máy">
                <input
                  id="dev-name"
                  className="tb-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </FormField>
              <FormField id="dev-attached" label="Gắn với">
                <input
                  id="dev-attached"
                  className="tb-input"
                  value={device.attached_to || "Kho chung"}
                  readOnly
                />
              </FormField>
            </div>
            <div className="tb-soft-box tb-bottom">
              <h2>Trước khi duyệt</h2>
              <ul>
                <li>Đối chiếu mã {code} với màn hình của máy thật trước khi duyệt.</li>
                <li>Máy vào ca ngay sau khi duyệt.</li>
              </ul>
            </div>
          </>
        )}

        <div className="tb-bottom">
          {msg ? <AlertBanner tone="error">{msg}</AlertBanner> : null}
          <div className="tb-action-bar">
            <div className="tb-action-group tb-action-group--end">
              {emergency ? (
                <Button size="lg" variant="secondary" onClick={() => onNavigate(back)}>
                  Hủy
                </Button>
              ) : (
                <Button
                  size="lg"
                  variant="danger"
                  disabled={busy}
                  onClick={() => setRejectOpen(true)}
                >
                  Không phải máy của đơn vị, từ chối
                </Button>
              )}
              <Button
                type="submit"
                size="lg"
                disabled={busy || !name.trim() || (emergency && !reason.value)}
              >
                {busy ? "Đang duyệt..." : emergency ? "Duyệt máy này" : "Duyệt máy"}
              </Button>
            </div>
          </div>
        </div>
      </form>

      <ConfirmModal
        open={rejectOpen}
        title="Từ chối máy mới?"
        description={`Máy ${code} sẽ không được cấp chứng chỉ hay token.`}
        confirmLabel="Từ chối máy"
        danger
        requireReason
        busy={busy}
        onCancel={() => setRejectOpen(false)}
        onConfirm={(text) => void reject(text)}
      />
    </section>
  );
}
