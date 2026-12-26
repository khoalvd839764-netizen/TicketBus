import React, { useCallback, useState } from "react";
import type { RouteSummary, TimetableItem } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, PageHeader, StateView, Tabs } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";

type DayType = "WEEKDAY" | "SATURDAY" | "SUNDAY_HOLIDAY";

const DAY_TABS: Array<{ value: DayType; label: string }> = [
  { value: "WEEKDAY", label: "Ngày thường (AB4)" },
  { value: "SATURDAY", label: "Thứ bảy (AB11)" },
  { value: "SUNDAY_HOLIDAY", label: "Chủ nhật, lễ (AB12)" },
];

export function TimetablesPage() {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [dayType, setDayType] = useState<DayType>("WEEKDAY");
  const [showNew, setShowNew] = useState(false);
  const [routeId, setRouteId] = useState("");
  const [direction, setDirection] = useState<"OUT" | "BACK">("OUT");
  const [firstTime, setFirstTime] = useState("05:30");
  const [lastTime, setLastTime] = useState("20:30");
  const [headwayMin, setHeadwayMin] = useState("15");
  const [validFrom, setValidFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const ttRes = useResource<{ items: TimetableItem[] }>(
    useCallback(() => api.listTimetables({ day_type: dayType }), [api, dayType]),
  );
  const routesRes = useResource<{ items: RouteSummary[] }>(useCallback(() => api.listPublicRoutes(), [api]));

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    const rid = routeId || routesRes.data?.items[0]?.id;
    if (!rid) return;
    setMsg(null);
    await run(async () => {
      try {
        const created = await api.createTimetable({
          route_id: rid,
          direction,
          day_type: dayType,
          mode: "HEADWAY",
          headway_rules: {
            first_time: firstTime,
            last_time: lastTime,
            headway_min: Number(headwayMin) || 15,
            duration_min: 50,
          },
          valid_from: validFrom,
        });
        setMsg({ tone: "ok", text: `Đã tạo lịch chạy và sinh ${created.trips_count} chuyến dự kiến.` });
        setShowNew(false);
        await ttRes.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể tạo lịch chạy.") });
      }
    });
  }

  // Chỉ hiện lịch đang chạy và lịch đã lên, bỏ bản đã hết hiệu lực
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
  const items = (ttRes.data?.items ?? []).filter((t) => !t.valid_to || t.valid_to >= today);

  return (
    <section className="tb-page" aria-labelledby="ab4-title">
      <PageHeader id="ab4-title" title="Lịch chạy tuyến" subtitle="Thiết lập khung giờ và tần suất xuất bến theo loại ngày (BE09)">
        <Button variant="primary" onClick={() => setShowNew((v) => !v)}>
          {showNew ? "Đóng" : "Thêm lịch chạy"}
        </Button>
      </PageHeader>

      <div style={{ marginBottom: 16 }}>
        <Tabs items={DAY_TABS} value={dayType} onChange={setDayType} label="Loại ngày lịch chạy" />
      </div>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {showNew ? (
        <form onSubmit={(e) => void onCreate(e)} className="tb-card" style={{ marginBottom: 20, padding: 20 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1.5fr 0.8fr 0.8fr 0.8fr 0.8fr 1fr auto", gap: 10, alignItems: "end" }}>
            <FormField id="tt-r" label="Tuyến">
              <select id="tt-r" className="tb-input" value={routeId || routesRes.data?.items[0]?.id || ""} onChange={(e) => setRouteId(e.target.value)}>
                {(routesRes.data?.items ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    Tuyến {r.ref} — {r.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="tt-dir" label="Chiều">
              <select id="tt-dir" className="tb-input" value={direction} onChange={(e) => setDirection(e.target.value as "OUT" | "BACK")}>
                <option value="OUT">Đi</option>
                <option value="BACK">Về</option>
              </select>
            </FormField>
            <FormField id="tt-f" label="Giờ đầu">
              <input id="tt-f" className="tb-input" value={firstTime} onChange={(e) => setFirstTime(e.target.value)} />
            </FormField>
            <FormField id="tt-l" label="Giờ cuối">
              <input id="tt-l" className="tb-input" value={lastTime} onChange={(e) => setLastTime(e.target.value)} />
            </FormField>
            <FormField id="tt-hw" label="Phút/chuyến">
              <input id="tt-hw" type="number" min={1} max={180} className="tb-input" value={headwayMin} onChange={(e) => setHeadwayMin(e.target.value)} />
            </FormField>
            <FormField id="tt-vf" label="Hiệu lực từ">
              <input id="tt-vf" type="date" className="tb-input" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
            </FormField>
            <Button type="submit" variant="primary" disabled={busy}>
              Lưu
            </Button>
          </div>
        </form>
      ) : null}

      {ttRes.loading && !ttRes.data ? (
        <StateView kind="loading" />
      ) : ttRes.error ? (
        <StateView kind="error" message={errorText(ttRes.error, "Không tải được lịch chạy.")} />
      ) : items.length === 0 ? (
        <StateView kind="empty" message="Chưa có lịch chạy cho loại ngày này." />
      ) : (
        <table className="tb-table">
          <thead>
            <tr>
              <th>Tuyến</th>
              <th>Chiều</th>
              <th>Chế độ</th>
              <th>Số chuyến dự kiến</th>
              <th>Hiệu lực từ</th>
            </tr>
          </thead>
          <tbody>
            {items.map((t) => (
              <tr key={t.id}>
                <td>
                  <strong>Tuyến {t.route_ref}</strong> — {t.route_name}
                </td>
                <td>
                  <Badge tone="trung-tinh">{t.direction === "OUT" ? "Chiều đi" : "Chiều về"}</Badge>
                </td>
                <td>{t.mode === "HEADWAY" ? "Theo tần suất" : "Danh sách giờ"}</td>
                <td className="tb-num">{t.trips_count}</td>
                <td className="tb-num">{t.valid_from}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
