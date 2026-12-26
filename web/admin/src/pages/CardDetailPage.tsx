import React, { useCallback, useState } from "react";
import type { ScanEvidence } from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  DataTable,
  FormField,
  LoadError,
  PageHeader,
  RoutePlate,
  StatPanel,
  StateView,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime, formatMoney, formatNumber, lowerFirst } from "../features/format";
import { useResource } from "../features/list/useResource";
import { BLOCK_REASON } from "../features/views";

export interface CardDetailPageProps {
  cardId: string;
}

type EvidenceRow = ScanEvidence & { id: string };

export function CardDetailPage({ cardId }: CardDetailPageProps) {
  const { api } = useAuth();
  const load = useCallback(() => api.getAdminCard(cardId), [api, cardId]);
  const state = useResource(load);

  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const { busy, run } = useAsyncAction();

  if (state.loading) return <StateView kind="loading" />;
  if (state.error) return <LoadError error={state.error} onRetry={() => void state.reload()} />;
  const card = state.data;
  if (!card) return <StateView kind="empty" />;

  const act = (action: "lock" | "unlock") => {
    if (!reason.trim()) {
      setErr("Bắt buộc nhập kết luận hoặc lý do.");
      return;
    }
    return run(async () => {
      setErr(null);
      setOkMsg(null);
      try {
        if (action === "lock") {
          await api.lockAdminCard(card.id, { reason: reason.trim() });
          setOkMsg("Đã khóa thẻ và cập nhật danh sách chặn xuống POS.");
        } else {
          await api.unlockAdminCard(card.id, { reason: reason.trim() });
          setOkMsg("Đã mở khóa thẻ và cập nhật danh sách chặn xuống POS.");
        }
        setReason("");
        await state.reload();
      } catch (e) {
        setErr(errorText(e, "Không thể cập nhật trạng thái thẻ."));
      }
    });
  };

  const scanRows: EvidenceRow[] = card.suspicious_scans.map((s, i) => ({
    ...s,
    id: s.scan_id ?? `scan-${i}`,
  }));

  const cols: Column<EvidenceRow>[] = [
    { key: "at", header: "Lúc", width: 178, render: (s) => formatDayTime(s.scanned_at) },
    {
      key: "route",
      header: "Tuyến, xe",
      width: 268,
      render: (s) => (
        <span className="tb-route-cell">
          {s.route ? <RoutePlate routeRef={s.route.ref} /> : "—"} {s.vehicle_plate ?? ""}
        </span>
      ),
    },
    { key: "stop", header: "Trạm", width: 346, render: (s) => s.stop_name ?? "—" },
    {
      key: "note",
      header: "Ghi chú",
      width: 328,
      render: (s) => (s.note ? <strong>{s.note}</strong> : "Lên xe"),
    },
  ];

  const locked = card.status === "LOCKED";
  const reasonText = card.lock_reason ? BLOCK_REASON[card.lock_reason] : null;
  const statusText = locked ? "Đã khóa" : card.status === "ACTIVE" ? "Đang dùng" : "Đã trả";

  return (
    <section className="tb-page" aria-labelledby="card-title">
      <PageHeader
        id="card-title"
        title={`Thẻ ${card.uid_suffix}`}
        subtitle={
          card.locked_at
            ? `Khóa ngày ${formatDayTime(card.locked_at)}${reasonText ? ` vì ${lowerFirst(reasonText)}` : ""}`
            : `Chủ thẻ: ${card.owner_phone_masked}`
        }
      />

      <StatPanel
        stats={[
          reasonText
            ? { label: "Lý do", value: reasonText, accent: true }
            : { label: "Trạng thái", value: statusText, accent: true },
          {
            label: card.lock_reason === "SUSPECTED_CLONE" ? "Lượt trùng" : "Lượt nghi vấn",
            value: formatNumber(card.suspicious_scans.length),
          },
          { label: "Số dư", value: formatMoney(card.balance) },
        ]}
      />

      {okMsg ? <AlertBanner tone="ok">{okMsg}</AlertBanner> : null}

      {scanRows.length === 0 ? (
        <StateView kind="empty" title="Chưa có lượt quét nào." />
      ) : (
        <DataTable
          className="tb-table--r58"
          columns={cols}
          rows={scanRows}
          caption="Lịch sử quét của thẻ"
        />
      )}

      {card.status !== "RETURNED" ? (
        <>
          <FormField id="card-reason" label="Kết luận, bắt buộc" className="tb-field--after">
            <input
              id="card-reason"
              type="text"
              className="tb-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Đã xác minh với chủ thẻ"
            />
          </FormField>
          {err ? <AlertBanner tone="error">{err}</AlertBanner> : null}
          <div className="tb-bottom tb-action-end">
            {locked ? (
              <Button
                size="lg"
                variant="secondary"
                className="tb-btn--w150"
                disabled={busy}
                onClick={() => void act("unlock")}
              >
                Mở khóa
              </Button>
            ) : (
              <Button
                size="lg"
                variant="danger"
                className="tb-btn--w150"
                disabled={busy}
                onClick={() => void act("lock")}
              >
                Khóa thẻ
              </Button>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
