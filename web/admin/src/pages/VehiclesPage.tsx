import React, { useCallback, useState } from "react";
import type { VehicleItem } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, PageHeader, StateView } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";

export function VehiclesPage({ readOnly = false, companyId }: { readOnly?: boolean; companyId?: string }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [showAdd, setShowAdd] = useState(false);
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

  async function onToggleStatus(v: VehicleItem) {
    setMsg(null);
    await run(async () => {
      try {
        await api.updateVehicle(v.id, { status: v.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" });
        setMsg({ tone: "ok", text: `Đã cập nhật trạng thái xe ${v.plate}.` });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không cập nhật được trạng thái xe.") });
      }
    });
  }

  const items = res.data?.items ?? [];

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
          <div style={{ display: "grid", gridTemplateColumns: "1fr 0.7fr 1fr 1fr auto", gap: 12, alignItems: "end" }}>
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

      {res.loading && !res.data ? (
        <StateView kind="loading" />
      ) : res.error ? (
        <StateView kind="error" message={errorText(res.error, "Không tải được danh sách xe.")} />
      ) : items.length === 0 ? (
        <StateView kind="empty" message="Chưa có xe nào." />
      ) : (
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
                  {v.badge_expires_on}{" "}
                  {v.badge_expired ? <Badge tone="xau">Hết hạn</Badge> : null}
                </td>
                <td>{v.has_exit_reader ? <Badge tone="tot">Đã gắn</Badge> : <span className="tb-muted">Chưa có</span>}</td>
                <td>
                  <Badge tone={v.status === "ACTIVE" ? "tot" : "trung-tinh"}>
                    {v.status === "ACTIVE" ? "Đang dùng" : "Ngừng dùng"}
                  </Badge>
                </td>
                {!readOnly ? (
                  <td>
                    <Button variant="secondary" disabled={busy} onClick={() => void onToggleStatus(v)}>
                      {v.status === "ACTIVE" ? "Ngừng dùng" : "Kích hoạt lại"}
                    </Button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
