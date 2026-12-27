import React, { useCallback, useState } from "react";
import type { VehicleItem } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, LoadError, Modal, PageHeader, StateView } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";
import { daysUntil, formatVnDate } from "../features/format";

export function VehiclesPage({ readOnly = false, companyId }: { readOnly?: boolean; companyId?: string }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [showAdd, setShowAdd] = useState(false);
  const [searchPlate, setSearchPlate] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "ACTIVE" | "INACTIVE">("");
  const [editing, setEditing] = useState<VehicleItem | null>(null);
  const [editSeats, setEditSeats] = useState("45");
  const [editBadgeNo, setEditBadgeNo] = useState("");
  const [editBadgeExp, setEditBadgeExp] = useState("");
  const [toggling, setToggling] = useState<VehicleItem | null>(null);
  const [toggleReason, setToggleReason] = useState("");
  const [plate, setPlate] = useState("");
  const [seats, setSeats] = useState("45");
  const [badgeNo, setBadgeNo] = useState("");
  const [badgeExp, setBadgeExp] = useState("2028-12-31");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const res = useResource<{ items: VehicleItem[] }>(
    useCallback(() => api.listVehicles({ company_id: companyId }), [api, companyId]),
  );

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!plate.trim() || !badgeNo.trim()) {
      setMsg({ tone: "error", text: "Vui lòng nhập đủ biển số và số phù hiệu." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        const created = await api.createVehicle({
          plate: plate.trim(),
          seats: Number(seats) || 45,
          badge_no: badgeNo.trim(),
          badge_expires_on: badgeExp,
        });
        setMsg({
          tone: "ok",
          text: created.company_activated
            ? `Đã thêm xe ${created.plate}. Đơn vị đã đủ điều kiện và tự động chuyển sang HOẠT ĐỘNG.`
            : `Đã thêm xe ${created.plate}.`,
        });
        setPlate("");
        setBadgeNo("");
        setShowAdd(false);
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể thêm xe.") });
      }
    });
  }

  async function onConfirmEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.updateVehicle(editing.id, {
          seats: Number(editSeats) || editing.seats,
          badge_no: editBadgeNo.trim() || editing.badge_no,
          badge_expires_on: editBadgeExp || editing.badge_expires_on,
        });
        setMsg({ tone: "ok", text: `Đã cập nhật thông tin xe ${editing.plate}.` });
        setEditing(null);
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không cập nhật được thông tin xe.") });
      }
    });
  }

  async function onConfirmToggle() {
    if (!toggling) return;
    if (toggling.status === "ACTIVE" && toggleReason.trim().length < 3) {
      setMsg({ tone: "error", text: "Vui lòng nhập lý do bảo dưỡng / tạm ngưng xe." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.updateVehicle(toggling.id, {
          status: toggling.status === "ACTIVE" ? "INACTIVE" : "ACTIVE",
          ...(toggling.status === "ACTIVE" ? { reason: toggleReason.trim() } : {}),
        });
        setMsg({
          tone: "ok",
          text: `Đã chuyển xe ${toggling.plate} sang ${toggling.status === "ACTIVE" ? "Ngừng dùng" : "Đang dùng"}.`,
        });
        setToggling(null);
        setToggleReason("");
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không cập nhật được trạng thái xe.") });
      }
    });
  }

  const allItems = res.data?.items ?? [];
  const items = allItems.filter((v) => {
    if (statusFilter && v.status !== statusFilter) return false;
    if (searchPlate.trim() && !v.plate.toLowerCase().includes(searchPlate.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <section className="tb-page" aria-labelledby="ad13-title">
      <PageHeader id="ad13-title" title="Danh sách xe và phù hiệu" subtitle="Xe hết hạn phù hiệu hoặc ngừng dùng sẽ bị chặn khi phân ca">
        {!readOnly ? (
          <Button variant="primary" onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? "Đóng" : "Thêm xe"}
          </Button>
        ) : null}
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {showAdd && !readOnly ? (
        <form onSubmit={(e) => void onCreate(e)} className="tb-card" style={{ marginBottom: 20, padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Thêm xe mới (AD14)</h3>
          <div className="tb-vehicle-add-grid">
            <FormField id="v-plate" label="Biển số">
              <input id="v-plate" className="tb-input" value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="51B-12345" />
            </FormField>
            <FormField id="v-seats" label="Số ghế">
              <input id="v-seats" type="number" min={8} max={120} className="tb-input" value={seats} onChange={(e) => setSeats(e.target.value)} />
            </FormField>
            <FormField id="v-bno" label="Số phù hiệu">
              <input id="v-bno" className="tb-input" value={badgeNo} onChange={(e) => setBadgeNo(e.target.value)} placeholder="PH-2026-001" />
            </FormField>
            <FormField id="v-bexp" label="Hạn phù hiệu">
              <input id="v-bexp" type="date" className="tb-input" value={badgeExp} onChange={(e) => setBadgeExp(e.target.value)} />
            </FormField>
            <Button type="submit" variant="primary" disabled={busy}>
              Lưu xe
            </Button>
          </div>
        </form>
      ) : null}

      <div style={{ display: "flex", gap: 12, marginBottom: 14, flexWrap: "wrap", alignItems: "center" }}>
        <input
          type="search"
          className="tb-input"
          style={{ maxWidth: 260 }}
          placeholder="Tìm theo biển số..."
          value={searchPlate}
          onChange={(e) => setSearchPlate(e.target.value)}
          aria-label="Tìm biển số xe"
        />
        <select
          className="tb-select"
          style={{ maxWidth: 200 }}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as "" | "ACTIVE" | "INACTIVE")}
          aria-label="Lọc trạng thái xe"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="ACTIVE">Đang dùng</option>
          <option value="INACTIVE">Ngừng dùng / Bảo dưỡng</option>
        </select>
        <span className="tb-muted">Hiển thị {items.length}/{allItems.length} xe</span>
      </div>

      {res.loading && !res.data ? (
        <StateView kind="loading" />
      ) : res.error ? (
        <LoadError error={res.error} onRetry={() => void res.reload()} />
      ) : items.length === 0 ? (
        <StateView kind="empty" message="Chưa có xe nào." />
      ) : (
        <div className="tb-table-wrap">
          <table className="tb-table">
            <thead>
              <tr>
                <th>Biển số</th>
                <th>Số ghế</th>
                <th>Số phù hiệu</th>
                <th>Hạn phù hiệu</th>
                <th>Đầu đọc cửa ra</th>
                <th>Trạng thái</th>
                {!readOnly ? <th>Thao tác</th> : null}
              </tr>
            </thead>
            <tbody>
              {items.map((v) => (
                <tr key={v.id}>
                  <td className="tb-num">
                    <strong>{v.plate}</strong>
                  </td>
                  <td className="tb-num">{v.seats}</td>
                  <td>{v.badge_no}</td>
                  <td className="tb-num">
                    {formatVnDate(v.badge_expires_on)}{" "}
                    {v.badge_expired ? (
                      <Badge tone="xau">Hết hạn</Badge>
                    ) : (() => {
                      const daysLeft = daysUntil(v.badge_expires_on);
                      return daysLeft >= 0 && daysLeft <= 30 ? (
                        <Badge tone="cho">Sắp hết hạn ({daysLeft} ngày)</Badge>
                      ) : null;
                    })()}
                  </td>
                  <td>{v.has_exit_reader ? <Badge tone="tot">Đã gắn</Badge> : <span className="tb-muted">Chưa có</span>}</td>
                  <td>
                    <Badge tone={v.status === "ACTIVE" ? "tot" : "trung-tinh"}>
                      {v.status === "ACTIVE" ? "Đang dùng" : "Ngừng dùng"}
                    </Badge>
                  </td>
                  {!readOnly ? (
                    <td>
                      <div style={{ display: "flex", gap: 8 }}>
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setEditing(v);
                            setEditSeats(String(v.seats));
                            setEditBadgeNo(v.badge_no);
                            setEditBadgeExp(v.badge_expires_on);
                          }}
                        >
                          Sửa
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setToggling(v);
                            setToggleReason("");
                          }}
                        >
                          {v.status === "ACTIVE" ? "Tạm ngưng" : "Kích hoạt lại"}
                        </Button>
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing ? (
        <Modal title={`Sửa thông tin xe ${editing.plate}`} busy={busy} onClose={() => setEditing(null)}>
          <form onSubmit={(e) => void onConfirmEdit(e)} style={{ display: "grid", gap: 12 }}>
            <FormField id="ev-seats" label="Số ghế">
              <input id="ev-seats" type="number" min={8} max={120} className="tb-input" value={editSeats} onChange={(e) => setEditSeats(e.target.value)} />
            </FormField>
            <FormField id="ev-bno" label="Số phù hiệu">
              <input id="ev-bno" className="tb-input" value={editBadgeNo} onChange={(e) => setEditBadgeNo(e.target.value)} />
            </FormField>
            <FormField id="ev-bexp" label="Hạn phù hiệu">
              <input id="ev-bexp" type="date" className="tb-input" value={editBadgeExp} onChange={(e) => setEditBadgeExp(e.target.value)} />
            </FormField>
            <div className="tb-action-bar" style={{ justifyContent: "flex-end" }}>
              <Button variant="secondary" type="button" onClick={() => setEditing(null)}>Hủy</Button>
              <Button variant="primary" type="submit" disabled={busy}>Lưu thay đổi</Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {toggling ? (
        <Modal
          title={toggling.status === "ACTIVE" ? `Tạm ngưng / Bảo dưỡng xe ${toggling.plate}` : `Kích hoạt lại xe ${toggling.plate}`}
          busy={busy}
          onClose={() => setToggling(null)}
        >
          {toggling.status === "ACTIVE" ? (
            <FormField id="tv-reason" label="Lý do tạm ngưng / bảo dưỡng *">
              <input
                id="tv-reason"
                className="tb-input"
                value={toggleReason}
                onChange={(e) => setToggleReason(e.target.value)}
                placeholder="Ví dụ: Bảo dưỡng định kỳ, sửa hộp số..."
              />
            </FormField>
          ) : (
            <p className="tb-muted">Xác nhận đưa xe {toggling.plate} hoạt động trở lại?</p>
          )}
          <div className="tb-action-bar" style={{ marginTop: 14, justifyContent: "flex-end" }}>
            <Button variant="secondary" onClick={() => setToggling(null)}>Hủy</Button>
            <Button variant="primary" disabled={busy} onClick={() => void onConfirmToggle()}>Xác nhận</Button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
