import React, { useCallback, useEffect, useState } from "react";
import type { AdminDevice, DeviceLifecycleEvent, VehicleItem } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmModal,
  FormField,
  ListState,
  LoadError,
  PageHeader,
  ReadOnlyBanner,
  StateView,
} from "../components";
import { auditActionLabel } from "../features/auditLabels";
import { useAuth } from "../features/auth/AuthContext";
import { deviceKindLabel, deviceStatusMeta } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { deviceName, formatClockOffset, isClockSkewWarning } from "../features/devices/devices";
import { errorText } from "../features/errors";
import { formatDateTime, formatPairing, formatRecent } from "../features/format";
import { usePagedList } from "../features/list/usePagedList";
import { useResource } from "../features/list/useResource";

interface Props {
  deviceId: string;
  mode: "it" | "company" | "center";
  onNavigate: (path: string) => void;
}

const STATUS_LABELS: Record<string, string> = {
  PENDING: "Chờ duyệt",
  ACTIVE: "Đang dùng",
  SUSPENDED: "Tạm khóa",
  REJECTED: "Từ chối",
  REVOKED: "Đã thu hồi",
};

function changeSummary(ev: DeviceLifecycleEvent): string {
  const parts: string[] = [];
  if (ev.before_status || ev.after_status) {
    const before = ev.before_status ? STATUS_LABELS[ev.before_status] ?? ev.before_status : "Mới";
    const after = ev.after_status ? STATUS_LABELS[ev.after_status] ?? ev.after_status : "—";
    parts.push(`Trạng thái: ${before} → ${after}`);
  }
  if (ev.before_vehicle_plate || ev.after_vehicle_plate) {
    parts.push(`Xe gắn: ${ev.before_vehicle_plate ?? "Chưa gắn"} → ${ev.after_vehicle_plate ?? "—"}`);
  }
  return parts.join(" · ") || "—";
}

export function DeviceDetailPage({ deviceId, mode, onNavigate }: Props) {
  const { api } = useAuth();
  const res = useResource<AdminDevice>(
    useCallback(() => api.getAdminDevice(deviceId), [api, deviceId]),
  );
  if (res.data) {
    return (
      <DeviceDetailView
        device={res.data}
        mode={mode}
        reloadDevice={res.reload}
        onNavigate={onNavigate}
      />
    );
  }
  if (res.error) return <LoadError error={res.error} onRetry={() => void res.reload()} />;
  return <StateView kind="loading" />;
}

function DeviceDetailView({
  device,
  mode,
  reloadDevice,
  onNavigate,
}: Omit<Props, "deviceId"> & { device: AdminDevice; reloadDevice: () => Promise<void> }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const back = `/${mode}/devices`;
  const statusMeta = deviceStatusMeta(device.status, device.suspicious);
  const skewWarning = device.clock_skew_warning ?? isClockSkewWarning(device.clock_offset_ms);
  const blacklistOutdated =
    device.blacklist_version != null &&
    device.server_blacklist_version != null &&
    device.blacklist_version < device.server_blacklist_version;

  const history = usePagedList<DeviceLifecycleEvent>(
    useCallback(
      (cursor) => api.listAdminDeviceHistory(device.id, { limit: 20, cursor }),
      [api, device.id],
    ),
  );

  const [dialog, setDialog] = useState<"suspend" | "unsuspend" | "assign" | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [vehicles, setVehicles] = useState<VehicleItem[]>([]);
  const [selectedPlate, setSelectedPlate] = useState(device.vehicle_plate ?? "");
  const [vehicleErr, setVehicleErr] = useState<string | null>(null);

  const canAssignVehicle =
    mode === "it" && device.kind === "EXIT_READER" && device.status !== "REVOKED";

  useEffect(() => {
    setSelectedPlate(device.vehicle_plate ?? "");
  }, [device.vehicle_plate]);

  useEffect(() => {
    if (!canAssignVehicle) return;
    let alive = true;
    api
      .listVehicles({ status: "ACTIVE" })
      .then((res) => {
        if (!alive) return;
        setVehicles(res.items);
        setVehicleErr(null);
      })
      .catch((err) => {
        if (!alive) return;
        setVehicleErr(errorText(err, "Không tải được danh sách xe của đơn vị."));
      });
    return () => {
      alive = false;
    };
  }, [api, canAssignVehicle]);

  async function refreshAll() {
    await Promise.all([reloadDevice(), history.reload()]);
  }

  async function handleSuspend(reason: string) {
    setMsg(null);
    await run(async () => {
      try {
        await api.suspendAdminDevice(device.id, { reason });
        setMsg({
          tone: "ok",
          text: `Đã tạm khóa máy ${deviceName(device)}. Các phiên đang mở đã bị thu hồi.`,
        });
        await refreshAll();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không tạm khóa được thiết bị.") });
      }
      setDialog(null);
    });
  }

  async function handleUnsuspend(reason: string) {
    setMsg(null);
    await run(async () => {
      try {
        await api.unsuspendAdminDevice(device.id, { reason });
        setMsg({
          tone: "ok",
          text: `Đã mở khóa máy ${deviceName(device)}. Thiết bị dùng lại được ngay.`,
        });
        await refreshAll();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không mở khóa được thiết bị.") });
      }
      setDialog(null);
    });
  }

  async function handleAssignVehicle() {
    const plate = selectedPlate.trim().toUpperCase();
    if (!plate) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.assignExitReaderVehicle(device.id, plate);
        setMsg({ tone: "ok", text: `Đã đổi xe gắn đầu đọc sang ${plate}.` });
        await refreshAll();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không đổi được xe gắn đầu đọc.") });
      }
      setDialog(null);
    });
  }

  const plateChanged =
    Boolean(selectedPlate.trim()) &&
    selectedPlate.trim().toUpperCase() !== (device.vehicle_plate ?? "").toUpperCase();

  const detailRows: Array<[string, React.ReactNode]> = [
    ["Loại thiết bị", deviceKindLabel(device.kind)],
    [
      "Trạng thái",
      <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
        <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
        {device.approved_in_emergency ? <Badge tone="cho">Duyệt khẩn cấp</Badge> : null}
      </span>,
    ],
    ["Gắn với", device.vehicle_plate || device.attached_to || "Kho chung"],
    ["Người dùng gần nhất", device.last_user_name ?? "Chưa dùng"],
    ["Dùng gần nhất", device.last_used_at ? formatRecent(device.last_used_at) : "Chưa dùng"],
    [
      "Liên lạc gần nhất",
      device.last_contact_at ? formatDateTime(device.last_contact_at) : "Chưa có",
    ],
    ["Đăng ký lúc", formatDateTime(device.enrolled_at)],
    [
      "Người duyệt / lúc duyệt",
      device.approved_at
        ? `${device.approved_by_name ?? "—"} · ${formatDateTime(device.approved_at)}`
        : "—",
    ],
  ];
  if (device.status === "PENDING" && device.pairing_code) {
    detailRows.push(["Mã ghép trên máy", formatPairing(device.pairing_code)]);
  }
  if (device.suspended_at) {
    detailRows.push(["Tạm khóa lúc", formatDateTime(device.suspended_at)]);
  }
  if (device.revoked_at) {
    detailRows.push(["Thu hồi lúc", formatDateTime(device.revoked_at)]);
  }
  if (device.decision_note) {
    detailRows.push(["Lý do / ghi chú gần nhất", device.decision_note]);
  }
  if (device.app_version || device.battery_pct != null || device.pending_count != null) {
    detailRows.push([
      "Tình trạng báo về",
      [
        device.app_version ? `Phiên bản ${device.app_version}` : null,
        device.battery_pct != null ? `Pin ${device.battery_pct}%` : null,
        device.pending_count != null ? `${device.pending_count} lượt chưa gửi` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    ]);
  }

  return (
    <section className="tb-page" aria-labelledby="device-detail-title">
      <PageHeader
        id="device-detail-title"
        title={deviceName(device)}
        subtitle={`${deviceKindLabel(device.kind)} · ${device.vehicle_plate || device.attached_to || "Kho chung"}`}
      >
        <Button variant="secondary" onClick={() => onNavigate(back)}>
          Quay lại danh sách
        </Button>
      </PageHeader>

      {mode === "center" ? <ReadOnlyBanner owner="IT đơn vị" /> : null}
      {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}

      {device.kind === "POS" && skewWarning ? (
        <AlertBanner tone="error">
          Đồng hồ máy đang lệch quá 5 phút ({formatClockOffset(device.clock_offset_ms)}). Cần chỉnh
          lại giờ trên thiết bị để tránh sai chống quẹt trùng và khung giờ tính giá.
        </AlertBanner>
      ) : null}

      <div className="tb-split">
        <div>
          <h2 className="tb-section-title">Thông tin thiết bị</h2>
          <dl className="tb-detail-list">
            {detailRows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          {device.kind === "POS" ? (
            <div className="tb-soft-box">
              <h2>Đồng bộ & đồng hồ máy POS</h2>
              <dl className="tb-detail-list">
                <div>
                  <dt>Phiên bản danh sách chặn</dt>
                  <dd>
                    {device.blacklist_version != null ? (
                      <>
                        <strong className="tb-num">v{device.blacklist_version}</strong>
                        {device.server_blacklist_version != null ? (
                          <span className="tb-muted">
                            {" "}
                            / máy chủ v{device.server_blacklist_version}
                          </span>
                        ) : null}
                        {blacklistOutdated ? (
                          <div style={{ marginTop: 4 }}>
                            <Badge tone="cho">Chưa mới nhất</Badge>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <span className="tb-muted">Máy chưa gửi dữ liệu</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Độ lệch đồng hồ so với máy chủ</dt>
                  <dd>
                    <span>{formatClockOffset(device.clock_offset_ms)}</span>
                    {skewWarning ? (
                      <div style={{ marginTop: 4 }}>
                        <Badge tone="xau">Cảnh báo lệch trên 5 phút</Badge>
                      </div>
                    ) : device.clock_offset_ms != null ? (
                      <div style={{ marginTop: 4 }}>
                        <Badge tone="tot">Trong ngưỡng cho phép</Badge>
                      </div>
                    ) : null}
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}

          {canAssignVehicle ? (
            <div className="tb-soft-box">
              <h2>Đổi xe gắn đầu đọc cửa ra</h2>
              {vehicleErr ? <AlertBanner tone="error">{vehicleErr}</AlertBanner> : null}
              <FormField id="reader-vehicle-select" label="Chọn xe đang hoạt động">
                <select
                  id="reader-vehicle-select"
                  className="tb-input"
                  value={selectedPlate}
                  onChange={(e) => setSelectedPlate(e.target.value)}
                  disabled={busy || vehicles.length === 0}
                >
                  <option value="">-- Chọn biển số xe --</option>
                  {vehicles.map((v) => {
                    const isCurrent =
                      v.plate.toUpperCase() === (device.vehicle_plate ?? "").toUpperCase();
                    const taken = Boolean(v.has_exit_reader && !isCurrent);
                    return (
                      <option key={v.id} value={v.plate} disabled={taken}>
                        {v.plate}
                        {isCurrent ? " (đang gắn)" : taken ? " (đã có đầu đọc)" : ""}
                      </option>
                    );
                  })}
                </select>
              </FormField>
              <div style={{ marginTop: 12 }}>
                <Button
                  disabled={busy || !plateChanged}
                  onClick={() => setDialog("assign")}
                >
                  Đổi xe gắn đầu đọc
                </Button>
              </div>
            </div>
          ) : null}

          {mode !== "center" ? (
            <div className="tb-soft-box">
              <h2>Thao tác thiết bị</h2>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {device.status === "PENDING" ? (
                  <Button onClick={() => onNavigate(`${back}/${device.id}/approve`)}>
                    {mode === "company" ? "Duyệt khẩn cấp" : "Duyệt máy"}
                  </Button>
                ) : null}
                {mode === "it" && device.status === "ACTIVE" ? (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setDialog("suspend")}
                  >
                    Tạm khóa máy
                  </Button>
                ) : null}
                {mode === "it" && device.status === "SUSPENDED" ? (
                  <Button disabled={busy} onClick={() => setDialog("unsuspend")}>
                    Mở khóa máy
                  </Button>
                ) : null}
                {device.status === "ACTIVE" || device.status === "SUSPENDED" ? (
                  <Button
                    variant="danger"
                    disabled={busy}
                    onClick={() => onNavigate(`${back}/${device.id}/revoke`)}
                  >
                    Thu hồi máy
                  </Button>
                ) : null}
              </div>
              {device.status === "SUSPENDED" ? (
                <p className="tb-muted" style={{ marginTop: 8 }}>
                  Máy đang tạm khóa: đã thu hồi phiên, chặn đăng nhập và quét mới; các lượt offline
                  ghi trước lúc khóa vẫn đồng bộ được. Mở khóa không cần đăng ký lại.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <div className="tb-bottom">
        <h2 className="tb-section-title">Lịch sử vòng đời thiết bị</h2>
        <ListState list={history} emptyTitle="Chưa có sự kiện vòng đời nào">
          <div className="tb-table-wrap">
            <table className="tb-table">
              <caption className="tb-sr-only">Lịch sử vòng đời thiết bị</caption>
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Sự kiện</th>
                  <th>Người thực hiện</th>
                  <th>Thay đổi</th>
                  <th>Lý do</th>
                </tr>
              </thead>
              <tbody>
                {history.items.map((ev) => (
                  <tr key={ev.id}>
                    <td>{formatDateTime(ev.at)}</td>
                    <td>{auditActionLabel(ev.action)}</td>
                    <td>{ev.actor_name ?? "Hệ thống"}</td>
                    <td>{changeSummary(ev)}</td>
                    <td>{ev.reason ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ListState>
      </div>

      <ConfirmModal
        open={dialog === "suspend"}
        title="Tạm khóa thiết bị?"
        description={`Thu hồi phiên hiện tại trên máy ${deviceName(device)}, chặn đăng nhập và quét mới. Lượt offline ghi trước lúc khóa vẫn đồng bộ được.`}
        confirmLabel="Tạm khóa máy"
        danger
        requireReason
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={(reason) => void handleSuspend(reason)}
      />

      <ConfirmModal
        open={dialog === "unsuspend"}
        title="Mở khóa thiết bị?"
        description={`Máy ${deviceName(device)} sẽ hoạt động lại ngay mà không cần đăng ký lại.`}
        confirmLabel="Mở khóa máy"
        requireReason
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={(reason) => void handleUnsuspend(reason)}
      />

      <ConfirmModal
        open={dialog === "assign"}
        title="Xác nhận đổi xe gắn đầu đọc?"
        description={`Đổi đầu đọc ${deviceName(device)} từ xe ${device.vehicle_plate ?? "chưa gắn"} sang xe ${selectedPlate.trim().toUpperCase()}? Lịch phân công và ghép lượt xuống xe sẽ chuyển theo xe mới.`}
        confirmLabel="Xác nhận đổi xe"
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => void handleAssignVehicle()}
      />
    </section>
  );
}
