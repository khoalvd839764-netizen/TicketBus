import React, { useCallback, useEffect, useState } from "react";
import type { Incident, IncidentKind } from "@ticketbus/api-client";
import { Button, Modal } from "../../components";
import { useAuth } from "../auth/AuthContext";
import { errorText } from "../errors";
import { formatDayTime } from "../format";

/** docs/04-functions/sos-incident.md: chưa có đẩy tức thời nên hỏi server theo nhịp. */
const POLL_MS = 5000;

export const KIND: Record<IncidentKind, string> = {
  UNSPECIFIED: "Chưa rõ loại",
  ASSAULT: "Hành hung, gây rối",
  MEDICAL: "Cấp cứu y tế",
  FIRE: "Cháy, khói",
  ACCIDENT: "Tai nạn",
  BREAKDOWN: "Xe hỏng",
  OTHER: "Việc khác",
};

/** Hai tiếng bíp; trình duyệt chặn âm thanh khi chưa thao tác thì bỏ qua. */
function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.35].forEach((at) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 960;
      gain.gain.value = 0.25;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.22);
    });
    setTimeout(() => void ctx.close(), 900);
  } catch {
    // không có loa hoặc trình duyệt không hỗ trợ: hộp thoại vẫn hiện
  }
}

function Details({ item }: { item: Incident }) {
  return (
    <dl className="tb-sos-details">
      <dt>Loại</dt>
      <dd>
        <strong>{KIND[item.kind]}</strong>
        {item.false_alarm ? " (người bấm báo là bấm nhầm)" : ""}
      </dd>
      <dt>Tuyến, xe</dt>
      <dd>
        Tuyến {item.route_ref}, {item.vehicle_plate ?? "chưa rõ biển số"}
      </dd>
      <dt>Người bấm</dt>
      <dd>{item.user_name ?? "Chưa rõ tên"}</dd>
      <dt>Lúc bấm</dt>
      <dd>{formatDayTime(item.pressed_at)}</dd>
      <dt>Vị trí</dt>
      <dd>
        {item.lat != null && item.lng != null ? (
          <a href={`https://www.openstreetmap.org/?mlat=${item.lat}&mlon=${item.lng}#map=17/${item.lat}/${item.lng}`} target="_blank" rel="noreferrer">
            {item.lat.toFixed(5)}, {item.lng.toFixed(5)}
          </a>
        ) : (
          "Máy chưa gửi vị trí"
        )}
      </dd>
    </dl>
  );
}

/** Đóng báo động: bắt buộc ghi cách xử lý. Dùng ở thẻ góc màn và tab Báo động SOS. */
export function ResolveModal({ item, onClose, onDone }: { item: Incident; onClose: () => void; onDone: () => void }) {
  const { api } = useAuth();
  const [note, setNote] = useState("");
  const [falseAlarm, setFalseAlarm] = useState(Boolean(item.false_alarm));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resolve = async () => {
    const trimmed = note.trim();
    if (!trimmed && !falseAlarm) return setError("Ghi cách xử lý trước khi đóng.");
    setBusy(true);
    setError(null);
    try {
      await api.resolveIncident(item.id, trimmed || "Quản lý xác nhận bấm nhầm.", falseAlarm);
      onDone();
    } catch (e) {
      setError(errorText(e, "Chưa gửi được lên máy chủ, thử lại."));
      setBusy(false);
    }
  };

  return (
    <Modal title="Đóng báo động" busy={busy} onClose={onClose}>
      <Details item={item} />
      <label style={{ display: "flex", alignItems: "center", gap: 8, margin: "10px 0" }}>
        <input
          type="checkbox"
          checked={falseAlarm}
          onChange={(e) => setFalseAlarm(e.target.checked)}
        />
        <span>Đánh dấu đây là bấm nhầm (False Alarm)</span>
      </label>
      <label htmlFor="sos-note">Đã xử lý thế nào</label>
      <textarea id="sos-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      {error ? <p className="tb-sos-error">{error}</p> : null}
      <div className="tb-modal-actions">
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Để sau
        </Button>
        <Button disabled={busy} onClick={() => void resolve()}>
          Đóng báo động
        </Button>
      </div>
    </Modal>
  );
}

/** Hộp cảnh báo SOS và thẻ báo động đang mở, hiện ở mọi màn của Quản lý đơn vị và Trung tâm. */
export function IncidentAlerts({
  center,
  onNavigate,
  hideDock,
}: {
  center: boolean;
  onNavigate: (path: string) => void;
  hideDock: boolean;
}) {
  const { api } = useAuth();
  const [items, setItems] = useState<Incident[]>([]);
  const [closing, setClosing] = useState<Incident | null>(null);
  const [expandedAcked, setExpandedAcked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lost, setLost] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems((await api.listOpenIncidents()).items);
      setLost(false);
    } catch {
      setLost(true);
    }
  }, [api]);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  // Trung tâm: khẩn cấp báo ngay, xe hỏng và việc khác chỉ báo khi đơn vị không nhận kịp (cờ từ server)
  const ringing = items.filter((i) => i.status === "NEW" && (!center || i.escalated));
  const current = closing ? null : ringing[0];

  useEffect(() => {
    if (!current) return;
    beep();
    const id = setInterval(beep, 4000);
    return () => clearInterval(id);
  }, [current?.id]);

  const act = async (job: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
      await load();
      return true;
    } catch (e) {
      setError(errorText(e, "Chưa gửi được lên máy chủ, thử lại."));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const rest = items.filter((i) => i.id !== current?.id);

  return (
    <>
      {current ? (
        <Modal
          title={`SOS từ xe ${current.vehicle_plate ?? ""}`}
          description={center ? `${current.company_name}, đơn vị chưa nhận` : undefined}
          busy={busy}
          onClose={() => undefined}
        >
          <div className="tb-sos-banner" role="alert">
            Gọi lại cho nhân viên trên xe. Nguy hiểm thì gọi 113, 114 hoặc 115.
          </div>
          <Details item={current} />
          {ringing.length > 1 ? <p>Còn {ringing.length - 1} báo động khác đang chờ.</p> : null}
          {error ? <p className="tb-sos-error">{error}</p> : null}
          <div className="tb-modal-actions">
            {current.kind === "BREAKDOWN" && !center ? (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => void act(() => api.ackIncident(current.id)).then((ok) => ok && onNavigate("/company/schedule"))}
              >
                Nhận và xếp ca thay thế
              </Button>
            ) : null}
            <Button variant="danger-solid" size="lg" disabled={busy} onClick={() => void act(() => api.ackIncident(current.id))}>
              Đã nhận
            </Button>
          </div>
        </Modal>
      ) : null}

      {closing ? (
        <ResolveModal
          item={closing}
          onClose={() => setClosing(null)}
          onDone={() => {
            setClosing(null);
            void load();
          }}
        />
      ) : null}

      {!hideDock && (rest.length || lost) ? (
        <aside className="tb-sos-dock" aria-label="Báo động SOS đang mở">
          {lost ? <div className="tb-sos-card">Mất liên lạc máy chủ, có thể đang lỡ báo động SOS.</div> : null}
          {rest.map((item) => {
            const isAcked = item.status === "ACKNOWLEDGED";
            const isExpanded = !isAcked || Boolean(expandedAcked[item.id]);
            if (isAcked && !isExpanded) {
              return (
                <div className="tb-sos-card tb-sos-card--compact" key={item.id}>
                  <span className="tb-sos-compact-text">
                    <strong>Tuyến {item.route_ref}</strong>
                    {item.vehicle_plate ? `, ${item.vehicle_plate}` : ""} · {item.acked_by_name ?? "Quản lý"} đã nhận
                  </span>
                  <Button
                    size="table"
                    variant="secondary"
                    aria-expanded={false}
                    onClick={() => setExpandedAcked((prev) => ({ ...prev, [item.id]: true }))}
                  >
                    Mở
                  </Button>
                </div>
              );
            }
            return (
              <div className="tb-sos-card" key={item.id}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <strong>
                    SOS tuyến {item.route_ref}, {item.vehicle_plate}
                  </strong>
                  {isAcked ? (
                    <Button
                      size="table"
                      variant="secondary"
                      aria-expanded={true}
                      onClick={() => setExpandedAcked((prev) => ({ ...prev, [item.id]: false }))}
                    >
                      Thu gọn
                    </Button>
                  ) : null}
                </div>
                <span>
                  {KIND[item.kind]}. {item.status === "NEW" ? "Chưa ai nhận" : `${item.acked_by_name ?? "Quản lý"} đã nhận`}
                </span>
                <div>
                  {item.status === "NEW" ? (
                    <Button size="table" variant="danger-solid" disabled={busy} onClick={() => void act(() => api.ackIncident(item.id))}>
                      Đã nhận
                    </Button>
                  ) : null}
                  {item.kind === "BREAKDOWN" && !center ? (
                    <Button size="table" variant="secondary" onClick={() => onNavigate("/company/schedule")}>
                      Xếp ca thay thế
                    </Button>
                  ) : null}
                  <Button
                    size="table"
                    variant="secondary"
                    onClick={() => setClosing(item)}
                  >
                    Đã xử lý
                  </Button>
                </div>
              </div>
            );
          })}
        </aside>
      ) : null}
    </>
  );
}
