import React, { useCallback, useEffect, useState } from "react";
import type { Incident, IncidentKind } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, DataTable, FormField, ListState, PageHeader, Tabs, type BadgeTone, type Column } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { errorText } from "../features/errors";
import { formatDayTime } from "../features/format";
import { KIND, ResolveModal } from "../features/incidents/IncidentAlerts";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";

const REFRESH_MS = 10_000;

const STATUS: Record<Incident["status"], { label: string; tone: BadgeTone }> = {
  NEW: { label: "Chưa ai nhận", tone: "xau" },
  ACKNOWLEDGED: { label: "Đang xử lý", tone: "cho" },
  RESOLVED: { label: "Đã đóng", tone: "tot" },
};

/** "sau 40 giây", "sau 3 phút": thời gian từ lúc bấm tới lúc có người nhận. */
function delay(from: string, to: string): string {
  const seconds = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
  return seconds < 60 ? `sau ${seconds} giây` : `sau ${Math.round(seconds / 60)} phút`;
}

/** Tab Báo động SOS: danh sách đang mở và lịch sử (docs/04-functions/sos-incident.md). */
export function SosPage({ center }: { center: boolean }) {
  const { api } = useAuth();
  const [kind, setKind] = useState<IncidentKind | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [closing, setClosing] = useState<Incident | null>(null);
  const [error, setError] = useState<string | null>(null);

  const list = usePagedList<Incident>(
    useCallback(
      (cursor) =>
        api.listIncidentHistory({ kind: kind || undefined, from: from || undefined, to: to || undefined, limit: PAGE_SIZE, cursor }),
      [api, kind, from, to],
    ),
  );

  // Tự làm mới để thấy báo động mới; đã mở thêm trang cũ thì để yên, không kéo người xem về đầu
  const paged = list.items.length > PAGE_SIZE;
  const { reload } = list;
  useEffect(() => {
    if (paged) return;
    const id = setInterval(() => void reload(), REFRESH_MS);
    return () => clearInterval(id);
  }, [reload, paged]);

  const acknowledge = async (id: string) => {
    setError(null);
    try {
      await api.ackIncident(id);
      await reload();
    } catch (e) {
      setError(errorText(e, "Chưa gửi được lên máy chủ, thử lại."));
    }
  };

  const cols: Column<Incident>[] = [
    { key: "at", header: "Lúc bấm", width: 130, render: (r) => formatDayTime(r.pressed_at) },
    {
      key: "kind",
      header: "Loại",
      width: 170,
      render: (r) => (
        <>
          <strong>{KIND[r.kind]}</strong>
          {r.false_alarm ? <div>Người bấm báo nhầm</div> : null}
        </>
      ),
    },
    {
      key: "bus",
      header: "Tuyến, xe",
      width: 190,
      render: (r) => (
        <>
          Tuyến {r.route_ref}, {r.vehicle_plate}
          <div>{center ? r.company_name : (r.user_name ?? "")}</div>
        </>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      width: 190,
      render: (r) => (
        <>
          <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
          {r.acked_at ? (
            <div>
              {r.acked_by_name ?? "Quản lý"} nhận {delay(r.pressed_at, r.acked_at)}
            </div>
          ) : null}
        </>
      ),
    },
    {
      key: "note",
      header: "Cách xử lý",
      width: 240,
      render: (r) => (r.resolution_note ? `${r.resolution_note} (${r.resolved_by_name ?? "Quản lý"})` : "Chưa đóng"),
    },
    {
      key: "actions",
      header: "Thao tác",
      width: 190,
      render: (r) =>
        r.status === "RESOLVED" ? null : (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {r.status === "NEW" ? (
              <Button size="table" variant="danger-solid" onClick={() => void acknowledge(r.id)}>
                Đã nhận
              </Button>
            ) : null}
            <Button size="table" variant="secondary" onClick={() => setClosing(r)}>
              Đã xử lý
            </Button>
          </div>
        ),
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="sos-title">
      <PageHeader id="sos-title" title="Báo động SOS" subtitle={center ? "Mọi đơn vị vận tải" : "Báo động từ xe của đơn vị"}>
        <Tabs
          label="Loại báo động"
          items={[{ value: "" as const, label: "Tất cả" }, ...(["ASSAULT", "MEDICAL", "FIRE", "ACCIDENT", "BREAKDOWN"] as const).map((k) => ({ value: k, label: KIND[k] }))]}
          value={kind}
          onChange={setKind}
        />
      </PageHeader>

      <div style={{ display: "flex", gap: 16, alignItems: "end", flexWrap: "wrap", marginBottom: 16 }}>
        <FormField id="sos-from" label="Từ ngày">
          <input id="sos-from" type="date" className="tb-input" value={from} onChange={(e) => setFrom(e.target.value)} />
        </FormField>
        <FormField id="sos-to" label="Đến ngày">
          <input id="sos-to" type="date" className="tb-input" value={to} onChange={(e) => setTo(e.target.value)} />
        </FormField>
      </div>
      {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}

      <ListState list={{ ...list, loading: list.loading && !list.items.length }} emptyTitle="Không có báo động nào trong khoảng này.">
        <DataTable columns={cols} rows={list.items} caption="Danh sách báo động SOS" />
      </ListState>

      {closing ? (
        <ResolveModal
          item={closing}
          onClose={() => setClosing(null)}
          onDone={() => {
            setClosing(null);
            void reload();
          }}
        />
      ) : null}
    </section>
  );
}
