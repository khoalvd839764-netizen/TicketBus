import React, { useCallback, useState } from "react";
import type { ReviewFlag } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  DataTable,
  FormField,
  LoadError,
  PageHeader,
  StatPanel,
  StateView,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayAt, formatDayTime, formatNumber, formatTime } from "../features/format";
import { useResource } from "../features/list/useResource";
import { mergeMissing, SCAN_METHOD, type EvidenceGroup } from "../features/views";

export interface ReviewFlagDetailPageProps {
  flagId: string;
  onNavigate: (path: string) => void;
}

const FLAG_TITLE: Record<ReviewFlag["kind"], string> = {
  CARD_TWO_BUSES: "Một thẻ trên hai xe cùng lúc",
  QR_TWO_BUSES: "Một mã QR trên hai xe cùng lúc",
  CCCD_TWO_BUSES: "Một CCCD trên hai xe cùng lúc",
  CHILD_TWO_BUSES: "Một mã trẻ em trên hai xe cùng lúc",
  CHILD_OVER_LIMIT: "Lượt trẻ em vượt giới hạn",
  MANUAL_HIGH: "Lượt thủ công cao bất thường",
  CHAIN_GAP: "Thiếu lượt trong chuỗi ghi",
  EXIT_NOT_ON_ROUTE: "Xác nhận xuống ở trạm xe chưa ghé",
  MOCK_LOCATION: "Vị trí giả lập khi xuống xe",
};

export function ReviewFlagDetailPage({ flagId, onNavigate }: ReviewFlagDetailPageProps) {
  const { api } = useAuth();
  const load = useCallback(() => api.getReviewFlag(flagId), [api, flagId]);
  const state = useResource(load);

  const [conclusion, setConclusion] = useState("");
  const [cardAction, setCardAction] = useState<"HOLD_AND_NOTIFY" | "LOCK_AND_NOTIFY" | "UNLOCK">("HOLD_AND_NOTIFY");
  const [notifyMessage, setNotifyMessage] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useAsyncAction();

  if (state.loading) return <StateView kind="loading" />;
  if (state.error) return <LoadError error={state.error} onRetry={() => void state.reload()} />;
  const flag = state.data;
  if (!flag) return <StateView kind="empty" />;

  const cardIsActive = flag.target_type === "CARD" && flag.card_status === "ACTIVE";
  const effectiveCardAction =
    flag.target_type === "CARD"
      ? cardAction === "HOLD_AND_NOTIFY" && cardIsActive
        ? "LOCK_AND_NOTIFY"
        : cardAction
      : undefined;

  const resolve = (status: "DISMISSED" | "CONFIRMED") => {
    if (!conclusion.trim()) {
      setErr("Bắt buộc ghi kết luận xử lý.");
      return;
    }
    if (status === "CONFIRMED") {
      if (
        (flag.target_type === "USER" || flag.target_type === "CHILD_PASS") &&
        !notifyMessage.trim()
      ) {
        setErr("Bắt buộc nhập nội dung thông báo gửi khách hàng hoặc phụ huynh.");
        return;
      }
      if (
        flag.target_type === "CARD" &&
        effectiveCardAction !== "UNLOCK" &&
        !notifyMessage.trim()
      ) {
        setErr("Bắt buộc nhập nội dung thông báo gửi khách hàng.");
        return;
      }
    }
    return run(async () => {
      setErr(null);
      try {
        await api.resolveReviewFlag(flag.id, {
          status,
          conclusion: conclusion.trim(),
          card_action: status === "CONFIRMED" ? effectiveCardAction : undefined,
          notify_message: status === "CONFIRMED" && notifyMessage.trim() ? notifyMessage.trim() : undefined,
        });
        onNavigate("/center/review-flags");
      } catch (e) {
        setErr(errorText(e, "Không thể ghi nhận kết luận."));
      }
    });
  };

  const scanRows = mergeMissing(flag.scans);
  const ratio = flag.evidence ?? null;
  // Ca chưa nhận tiền thì server giấu số lượt
  const count = (n: number | null) => (n === null ? "Hiện sau khi nhận tiền ca" : formatNumber(n));
  const sameDay = (iso: string | null) =>
    !!iso && new Date(iso).toDateString() === new Date(flag.occurred_at).toDateString();
  const chain = flag.kind === "CHAIN_GAP";

  const cols: Column<EvidenceGroup>[] = [
    { key: "seq", header: "Số thứ tự", width: 138, render: (s) => <span className="tb-fig">{s.seqLabel}</span> },
    {
      key: "at",
      header: "Lúc",
      width: 158,
      render: (s) =>
        s.missing ? "Không rõ" : sameDay(s.scanned_at) ? formatTime(s.scanned_at) : formatDayTime(s.scanned_at),
    },
    {
      key: "method",
      header: "Loại",
      width: chain ? 458 : 200,
      render: (s) =>
        s.missing ? (
          <strong>{s.note ?? "Máy chủ chưa nhận được"}</strong>
        ) : s.method ? (
          SCAN_METHOD[s.method]
        ) : (
          "—"
        ),
    },
    ...(chain
      ? []
      : [
          {
            key: "route",
            header: "Tuyến, xe",
            width: 258,
            render: (s: EvidenceGroup) =>
              [s.route ? `Tuyến ${s.route.ref}` : null, s.vehicle_plate].filter(Boolean).join(", ") || "—",
          },
        ]),
    { key: "stop", header: "Trạm", width: 178, render: (s) => (s.missing ? "" : (s.stop_name ?? "—")) },
    {
      key: "state",
      header: "Tình trạng",
      width: 188,
      render: (s) => <Badge tone={s.missing ? "xau" : "tot"}>{s.missing ? "Thiếu" : "Có"}</Badge>,
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="flag-title">
      <PageHeader
        id="flag-title"
        title={FLAG_TITLE[flag.kind] ?? flag.kind}
        subtitle={[flag.target_label, flag.company?.name, formatDayAt(flag.occurred_at)]
          .filter(Boolean)
          .join(", ")}
      />

      <StatPanel
        stats={[
          flag.missing_count !== null
            ? { label: "Lượt bị thiếu", value: formatNumber(flag.missing_count), accent: true }
            : { label: "Số lượt", value: formatNumber(flag.scan_count), accent: true },
          ...(flag.shift_scan_count !== null
            ? [{ label: "Lượt trong ca", value: formatNumber(flag.shift_scan_count) }]
            : []),
          ...(flag.user_name
            ? [{ label: chain ? "Người giữ máy" : "Người liên quan", value: flag.user_name }]
            : []),
        ]}
      />

      {ratio ? (
        <StatPanel
          stats={[
            { label: "Thủ công và CCCD", value: `${formatNumber(ratio.percent)}%`, accent: true },
            { label: "Ngưỡng", value: `${formatNumber(ratio.max_percent)}%, ca từ ${formatNumber(ratio.min_scans)} lượt` },
            { label: "Thủ công", value: count(ratio.manual_scans) },
            { label: "CCCD", value: count(ratio.cccd_scans) },
            { label: "Tổng lượt tính", value: count(ratio.total_scans) },
          ]}
        />
      ) : null}

      {scanRows.length === 0 ? (
        ratio ? null : <StateView kind="empty" title="Chưa có dữ liệu đối chiếu." />
      ) : (
        <DataTable
          className="tb-table--r58"
          columns={cols}
          rows={scanRows}
          rowClassName={(s) => (s.missing ? "tb-row--active" : "")}
          caption="Chi tiết bằng chứng nghi vấn"
        />
      )}

      {flag.status === "OPEN" ? (
        <>
          <FormField id="flag-conclusion" label="Ghi chú kết luận" className="tb-field--after">
            <input
              id="flag-conclusion"
              type="text"
              className="tb-input"
              value={conclusion}
              onChange={(e) => setConclusion(e.target.value)}
              placeholder="Ví dụ: Yêu cầu đơn vị mang máy về kiểm tra"
            />
          </FormField>

          {flag.target_type === "CARD" ? (
            <div className="tb-field--after" style={{ display: "grid", gap: 12 }}>
              <FormField id="flag-card-action" label="Việc tiếp theo nếu đánh dấu vi phạm">
                <select
                  id="flag-card-action"
                  className="tb-input"
                  value={effectiveCardAction}
                  onChange={(e) =>
                    setCardAction(e.target.value as "HOLD_AND_NOTIFY" | "LOCK_AND_NOTIFY" | "UNLOCK")
                  }
                >
                  {cardIsActive ? (
                    <option value="LOCK_AND_NOTIFY">Khóa thẻ và báo khách</option>
                  ) : (
                    <option value="HOLD_AND_NOTIFY">Giữ khóa thẻ và báo khách</option>
                  )}
                  <option value="UNLOCK">Mở khóa thẻ</option>
                </select>
              </FormField>
              {effectiveCardAction !== "UNLOCK" ? (
                <FormField id="flag-notify-msg" label="Nội dung thông báo gửi khách (bắt buộc khi giữ/khóa thẻ)">
                  <input
                    id="flag-notify-msg"
                    type="text"
                    className="tb-input"
                    value={notifyMessage}
                    onChange={(e) => setNotifyMessage(e.target.value)}
                    placeholder="Ví dụ: Thẻ của bạn tạm khóa để xác minh giao dịch trùng giờ."
                  />
                </FormField>
              ) : null}
            </div>
          ) : null}

          {flag.target_type === "USER" || flag.target_type === "CHILD_PASS" ? (
            <FormField
              id="flag-notify-msg"
              label={
                flag.target_type === "CHILD_PASS"
                  ? "Nội dung thông báo gửi phụ huynh (bắt buộc khi đánh dấu vi phạm)"
                  : "Nội dung thông báo gửi khách (bắt buộc khi đánh dấu vi phạm)"
              }
              className="tb-field--after"
            >
              <input
                id="flag-notify-msg"
                type="text"
                className="tb-input"
                value={notifyMessage}
                onChange={(e) => setNotifyMessage(e.target.value)}
                placeholder="Nhập thông báo gửi tới khách hàng..."
              />
            </FormField>
          ) : null}

          {flag.target_type === "DEVICE" ? (
            <p className="tb-muted" style={{ marginTop: 8 }}>
              Khi đánh dấu vi phạm, IT của đơn vị nhận ngay yêu cầu kiểm tra máy này.
            </p>
          ) : null}
          {flag.target_type === "SHIFT" ? (
            <p className="tb-muted" style={{ marginTop: 8 }}>
              Khi đánh dấu vi phạm, ca này sẽ hiện ở mục Cần xử lý của Quản lý đơn vị cho tới khi họ bấm Đã xem.
            </p>
          ) : null}

          {err ? <AlertBanner tone="error">{err}</AlertBanner> : null}
          <div className="tb-bottom tb-action-end">
            <Button
              size="lg"
              variant="secondary"
              className="tb-btn--w150"
              disabled={busy}
              onClick={() => void resolve("DISMISSED")}
            >
              Bỏ qua
            </Button>
            <Button size="lg" className="tb-btn--w210" disabled={busy} onClick={() => void resolve("CONFIRMED")}>
              Đánh dấu vi phạm
            </Button>
          </div>
        </>
      ) : (
        <div className="tb-info-box tb-field--after" style={{ display: "grid", gap: 8 }}>
          <div>
            <Badge tone={flag.status === "CONFIRMED" ? "xau" : "trung-tinh"}>
              {flag.status === "CONFIRMED" ? "Đã xác nhận vi phạm" : "Đã bỏ qua"}
            </Badge>
          </div>
          <p style={{ margin: 0 }}>{flag.conclusion ?? "—"}</p>
          {flag.support_ticket ? (
            <div style={{ borderTop: "1px solid var(--mau-duong-ke)", paddingTop: 8 }}>
              <strong>Yêu cầu kiểm tra máy gửi IT đơn vị:</strong>{" "}
              <Badge tone={flag.support_ticket.status === "RESOLVED" ? "tot" : "cho"}>
                {flag.support_ticket.status === "RESOLVED"
                  ? "IT đã xử lý xong"
                  : flag.support_ticket.status === "IN_PROGRESS"
                    ? "IT đang kiểm tra"
                    : "Chờ IT tiếp nhận"}
              </Badge>
              {flag.support_ticket.resolution ? (
                <p style={{ margin: "6px 0 0" }}>
                  Cách IT xử lý: {flag.support_ticket.resolution}
                  {flag.support_ticket.handled_by_name ? ` (${flag.support_ticket.handled_by_name})` : ""}
                </p>
              ) : null}
            </div>
          ) : null}
          {flag.target_type === "SHIFT" && flag.status === "CONFIRMED" ? (
            <p className="tb-muted" style={{ margin: 0 }}>
              {flag.company_seen_at
                ? `Quản lý đơn vị đã xác nhận xem (${flag.company_seen_by_name ?? "Quản lý đơn vị"}, ${formatDayTime(flag.company_seen_at)}).`
                : "Đang chờ Quản lý đơn vị xác nhận đã xem."}
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
