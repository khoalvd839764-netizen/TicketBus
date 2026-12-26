import React, { useCallback, useState } from "react";
import type { DispatchShiftItem, ReplacementStaff, RouteSummary, VehicleItem } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, Modal, PageHeader, StateView } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { todayIsoLocal } from "../features/format";
import { useResource } from "../features/list/useResource";

export function DispatchPage({ readOnly = false, companyId }: { readOnly?: boolean; companyId?: string }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [workDate, setWorkDate] = useState(todayIsoLocal);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // AD9: Sinh ca từ lịch chạy
  const [showGen, setShowGen] = useState(false);
  const [genRouteId, setGenRouteId] = useState("");
  const [genVehicles, setGenVehicles] = useState("2");

  // AD1: Báo vắng & chọn người thay
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [replacements, setReplacements] = useState<ReplacementStaff[]>([]);
  const [selectedRepl, setSelectedRepl] = useState("");
  const [overrideReason, setOverrideReason] = useState("");

  // BUG-011: Đổi xe khẩn cấp khi xe hỏng (BREAKDOWN)
  const [swappingItem, setSwappingItem] = useState<DispatchShiftItem | null>(null);
  const [swapPlate, setSwapPlate] = useState("");
  const [swapReason, setSwapReason] = useState("Xe hỏng giữa ngày (BREAKDOWN)");

  const dispatchRes = useResource<{ date: string; items: DispatchShiftItem[] }>(
    useCallback(() => api.getDispatchToday({ date: workDate, company_id: companyId }), [api, workDate, companyId]),
  );
  const routesRes = useResource<{ items: RouteSummary[] }>(
    useCallback(() => api.listPublicRoutes(), [api]),
  );
  const vehiclesRes = useResource<{ items: VehicleItem[] }>(
    useCallback(() => api.listVehicles({ company_id: companyId }), [api, companyId]),
  );
  const validVehicles = (vehiclesRes.data?.items ?? []).filter((v) => v.status === "ACTIVE" && !v.badge_expired);

  async function onGenerateShifts(e: React.FormEvent) {
    e.preventDefault();
    const rid = genRouteId || routesRes.data?.items[0]?.id;
    if (!rid) return;
    setMsg(null);
    await run(async () => {
      try {
        const res = await api.generateShifts({
          route_id: rid,
          work_date: workDate,
          num_vehicles: Math.max(1, Number(genVehicles) || 1),
        });
        const warnText = res.warnings.length ? ` Cảnh báo: ${res.warnings.join(" ")}` : "";
        setMsg({
          tone: "ok",
          text: `${res.idempotent ? "Đã có sẵn" : "Đã sinh"} ${res.items.length} ca từ lịch chạy.${warnText}`,
        });
        setShowGen(false);
        await dispatchRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể sinh ca từ lịch chạy.") });
      }
    });
  }

  async function onMarkAbsent(item: DispatchShiftItem) {
    setMsg(null);
    await run(async () => {
      try {
        const res = await api.markShiftAbsent(item.id, "Báo vắng điều độ");
        setReplacingId(item.id);
        setReplacements(res.replacements);
        setSelectedRepl(res.replacements[0]?.id ?? "");
        setMsg({ tone: "ok", text: "Đã đánh dấu vắng. Chọn người thay hợp lệ bên dưới." });
        await dispatchRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể báo vắng ca này.") });
      }
    });
  }

  async function onOpenReplace(item: DispatchShiftItem) {
    setMsg(null);
    await run(async () => {
      try {
        const res = await api.listShiftReplacements(item.id);
        setReplacingId(item.id);
        setReplacements(res.items);
        setSelectedRepl(res.items[0]?.id ?? "");
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không tải được danh sách người thay.") });
      }
    });
  }

  async function onConfirmReplace() {
    if (!replacingId || !selectedRepl) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.replaceShiftStaff(replacingId, {
          user_id: selectedRepl,
          override_reason: overrideReason.trim() || undefined,
        });
        setMsg({ tone: "ok", text: "Đã đổi nhân viên thay thế thành công." });
        setReplacingId(null);
        setOverrideReason("");
        await dispatchRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể gán người thay.") });
      }
    });
  }

  async function onConfirmSwapVehicle() {
    if (!swappingItem || !swapPlate) return;
    setMsg(null);
    await run(async () => {
      try {
        const res = await api.swapShiftVehicle(swappingItem.id, {
          vehicle_plate: swapPlate,
          reason: swapReason.trim() || "BREAKDOWN",
        });
        setMsg({
          tone: "ok",
          text: `Đã đổi xe từ ${res.old_vehicle_plate ?? "—"} sang ${res.vehicle_plate}${res.updated_assignments > 1 ? ` (${res.updated_assignments} ca được cập nhật)` : ""}.`,
        });
        setSwappingItem(null);
        await dispatchRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể đổi xe thay thế.") });
      }
    });
  }

  const items = dispatchRes.data?.items ?? [];

  return (
    <section className="tb-page" aria-labelledby="ad1-title">
      <PageHeader
        id="ad1-title"
        title={readOnly ? "Điều độ theo đơn vị (chỉ xem)" : "Điều độ hôm nay"}
        subtitle="Theo dõi ca chạy, sinh ca từ lịch chạy, báo vắng và xếp người thay"
      >
        <input
          type="date"
          className="tb-input"
          value={workDate}
          onChange={(e) => setWorkDate(e.target.value)}
          aria-label="Ngày điều độ"
        />
        {!readOnly ? (
          <Button variant="primary" onClick={() => setShowGen((v) => !v)}>
            {showGen ? "Đóng sinh ca" : "Chia ca từ lịch chạy"}
          </Button>
        ) : null}
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {showGen && !readOnly ? (
        <form onSubmit={(e) => void onGenerateShifts(e)} className="tb-card" style={{ marginBottom: 20, padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Sinh ca từ lịch chạy (AD9)</h3>
          <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr auto", gap: 12, alignItems: "end" }}>
            <FormField id="ad9-route" label="Tuyến">
              <select
                id="ad9-route"
                className="tb-input"
                value={genRouteId || routesRes.data?.items[0]?.id || ""}
                onChange={(e) => setGenRouteId(e.target.value)}
              >
                {(routesRes.data?.items ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    Tuyến {r.ref} — {r.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="ad9-num" label="Số xe chạy">
              <input
                id="ad9-num"
                type="number"
                min={1}
                max={50}
                className="tb-input"
                value={genVehicles}
                onChange={(e) => setGenVehicles(e.target.value)}
              />
            </FormField>
            <Button type="submit" variant="primary" disabled={busy}>
              Sinh ca
            </Button>
          </div>
        </form>
      ) : null}

      {replacingId && !readOnly ? (
        <div className="tb-card" style={{ marginBottom: 20, padding: 20 }}>
          <h3 style={{ marginTop: 0 }}>Chọn nhân viên thay thế hợp lệ</h3>
          {replacements.length === 0 ? (
            <AlertBanner tone="error">Không có nhân viên rảnh phù hợp trong khung giờ này.</AlertBanner>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto auto", gap: 12, alignItems: "end" }}>
              <FormField id="ad1-repl" label="Nhân viên thay">
                <select
                  id="ad1-repl"
                  className="tb-input"
                  value={selectedRepl}
                  onChange={(e) => setSelectedRepl(e.target.value)}
                >
                  {replacements.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} {u.username ? `(${u.username})` : ""}
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField id="ad1-ov" label="Lý do ghi đè (nếu vi phạm mềm)">
                <input
                  id="ad1-ov"
                  className="tb-input"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Để trống nếu không vi phạm"
                />
              </FormField>
              <Button variant="primary" disabled={busy} onClick={() => void onConfirmReplace()}>
                Xác nhận đổi
              </Button>
              <Button variant="secondary" onClick={() => setReplacingId(null)}>
                Hủy
              </Button>
            </div>
          )}
        </div>
      ) : null}

      {dispatchRes.loading && !dispatchRes.data ? (
        <StateView kind="loading" />
      ) : dispatchRes.error ? (
        <StateView kind="error" message={errorText(dispatchRes.error, "Không tải được bảng điều độ.")} />
      ) : items.length === 0 ? (
        <StateView kind="empty" message="Chưa có ca phân công nào trong ngày này." />
      ) : (
        <table className="tb-table">
          <thead>
            <tr>
              <th>Tuyến</th>
              <th>Xe</th>
              <th>Nhân viên</th>
              <th>Khung giờ</th>
              <th>Chuyến (TT/KH)</th>
              <th>Trạng thái</th>
              {!readOnly ? <th>Thao tác</th> : null}
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.id}>
                <td>{it.route ? `Tuyến ${it.route.ref}` : "Quầy"}</td>
                <td className="tb-num">{it.vehicle_plate ?? "—"}</td>
                <td>{it.user_name ?? "Chưa gán"}</td>
                <td className="tb-num">
                  {new Date(it.start_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} –{" "}
                  {new Date(it.end_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
                </td>
                <td className="tb-num">
                  {it.actual_trips}/{it.planned_trips}
                </td>
                <td>
                  <Badge
                    tone={
                      it.status === "OPEN" || it.status === "DONE"
                        ? "tot"
                        : it.status === "NEEDS_REPLACEMENT"
                          ? "xau"
                          : "cho"
                    }
                  >
                    {it.status === "NEEDS_REPLACEMENT"
                      ? "Cần người thay"
                      : it.status === "OPEN"
                        ? "Đang chạy"
                        : it.status === "DONE"
                          ? "Đã kết"
                          : it.status === "DRAFT"
                            ? "Chưa gán"
                            : "Chưa mở"}
                  </Badge>
                </td>
                {!readOnly ? (
                  <td>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {it.status !== "OPEN" && it.status !== "DONE" ? (
                        <>
                          <Button variant="secondary" disabled={busy} onClick={() => void onMarkAbsent(it)}>
                            Báo vắng
                          </Button>
                          <Button variant="primary" disabled={busy} onClick={() => void onOpenReplace(it)}>
                            Đổi người
                          </Button>
                        </>
                      ) : null}
                      {it.route && !it.shift_id && it.status !== "OPEN" && it.status !== "DONE" ? (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setSwappingItem(it);
                            const alt = validVehicles.find((v) => v.plate !== it.vehicle_plate);
                            setSwapPlate(alt?.plate ?? validVehicles[0]?.plate ?? "");
                            setSwapReason("Xe hỏng giữa ngày (BREAKDOWN)");
                          }}
                        >
                          Đổi xe
                        </Button>
                      ) : null}
                      {it.route && it.status === "OPEN" ? (
                        <span className="tb-muted">Xe hỏng: kết ca này rồi tạo ca mới trên xe thay thế.</span>
                      ) : null}
                      {it.status === "DONE" ? <span className="tb-muted">Đã kết</span> : null}
                    </div>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {swappingItem ? (
        <Modal
          title={`Đổi xe thay thế khẩn cấp (${swappingItem.vehicle_plate ?? "Chưa có xe"})`}
          busy={busy}
          onClose={() => {
            if (!busy) setSwappingItem(null);
          }}
        >
          <p className="tb-muted" style={{ marginBottom: 12 }}>
            Đổi xe cho ca tuyến {swappingItem.route?.ref ?? "—"} ({swappingItem.user_name ?? "Chưa gán"}).
            Chỉ đổi được xe của ca chưa mở.
          </p>
          <FormField id="swap-plate" label="Chọn xe thay thế hợp lệ *">
            <select
              id="swap-plate"
              className="tb-select"
              value={swapPlate}
              onChange={(e) => setSwapPlate(e.target.value)}
            >
              {validVehicles.map((v) => (
                <option key={v.id} value={v.plate}>
                  {v.plate} ({v.seats} ghế · phù hiệu tới {v.badge_expires_on})
                </option>
              ))}
            </select>
          </FormField>
          <FormField id="swap-reason" label="Lý do đổi xe">
            <input
              id="swap-reason"
              className="tb-input"
              value={swapReason}
              onChange={(e) => setSwapReason(e.target.value)}
            />
          </FormField>
          <div className="tb-action-bar" style={{ marginTop: 14, justifyContent: "flex-end" }}>
            <Button variant="secondary" disabled={busy} onClick={() => setSwappingItem(null)}>
              Hủy
            </Button>
            <Button variant="primary" disabled={busy || !swapPlate} onClick={() => void onConfirmSwapVehicle()}>
              Xác nhận đổi xe
            </Button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
