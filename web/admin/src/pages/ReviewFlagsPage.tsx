import React, { useCallback, useState } from "react";
import type { ReviewFlag } from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  DataTable,
  FormField,
  ListState,
  Modal,
  PageHeader,
  Tabs,
  type Column,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime, formatNumber } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";

export interface ReviewFlagsPageProps {
  onNavigate: (path: string) => void;
}

const FLAG_KIND: Record<ReviewFlag["kind"], string> = {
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

const TABS: Array<{ value: ReviewFlag["status"]; label: string }> = [
  { value: "OPEN", label: "Chờ xem" },
  { value: "CONFIRMED", label: "Vi phạm" },
  { value: "DISMISSED", label: "Đã bỏ qua" },
];

export function ReviewFlagsPage({ onNavigate }: ReviewFlagsPageProps) {
  const { api } = useAuth();
  const [status, setStatus] = useState<ReviewFlag["status"]>("OPEN");
  const [dismissing, setDismissing] = useState<ReviewFlag | null>(null);
  const list = usePagedList<ReviewFlag>(
    useCallback(
      (cursor) => api.listReviewFlags({ status, limit: PAGE_SIZE, cursor }),
      [api, status],
    ),
  );

  const cols: Column<ReviewFlag>[] = [
    { key: "kind", header: "Dấu hiệu", width: 308, render: (r) => <strong>{FLAG_KIND[r.kind] ?? r.kind}</strong> },
    { key: "where", header: "Ở đâu", width: 300, render: (r) => r.target_label },
    { key: "cnt", header: "Số lượt", width: 86, align: "right", render: (r) => <span className="tb-fig tb-fig--lg">{formatNumber(r.scan_count)}</span> },
    { key: "at", header: "Lúc", width: 162, render: (r) => formatDayTime(r.occurred_at) },
    {
      key: "act",
      header: "",
      width: 264,
      align: "right",
      render: (r) => (
        <div className="tb-table-actions">
          <Button
            size="table"
            variant="secondary"
            className="tb-btn--w118"
            onClick={() => onNavigate(`/center/review-flags/${r.id}`)}
          >
            Xem lượt
          </Button>
          {r.status === "OPEN" ? (
            <Button size="table" variant="secondary" className="tb-btn--soft" onClick={() => setDismissing(r)}>
              Bỏ qua
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="flags-title">
      <PageHeader id="flags-title" title="Lượt nghi vấn" subtitle="Hệ thống tự đánh dấu, người xem quyết định">
        <Tabs label="Trạng thái xử lý" items={TABS} value={status} onChange={setStatus} />
      </PageHeader>

      <ListState
        list={{ ...list, loading: list.loading && !list.items.length }}
        emptyTitle="Không có lượt nghi vấn nào."
      >
        <DataTable className="tb-table--r68" columns={cols} rows={list.items} caption="Danh sách lượt nghi vấn" />
      </ListState>

      {dismissing ? (
        <DismissModal
          flag={dismissing}
          onClose={() => setDismissing(null)}
          onDone={() => {
            setDismissing(null);
            void list.reload();
          }}
        />
      ) : null}
    </section>
  );
}

function DismissModal({
  flag,
  onClose,
  onDone,
}: {
  flag: ReviewFlag;
  onClose: () => void;
  onDone: () => void;
}) {
  const { api } = useAuth();
  const [conclusion, setConclusion] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useAsyncAction();

  return (
    <Modal
      title="Bỏ qua lượt nghi vấn"
      description={`${FLAG_KIND[flag.kind] ?? flag.kind}: ${flag.target_label}`}
      busy={busy}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!conclusion.trim()) return;
          void run(async () => {
            setErr(null);
            try {
              await api.resolveReviewFlag(flag.id, {
                status: "DISMISSED",
                conclusion: conclusion.trim(),
              });
              onDone();
            } catch (error) {
              setErr(errorText(error, "Không thể ghi nhận kết luận."));
            }
          });
        }}
      >
        <FormField id="dismiss-conclusion" label="Kết luận, bắt buộc">
          <input
            id="dismiss-conclusion"
            className="tb-input"
            value={conclusion}
            onChange={(e) => setConclusion(e.target.value)}
          />
        </FormField>
        {err ? <AlertBanner tone="error">{err}</AlertBanner> : null}
        <div className="tb-modal-actions">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" disabled={busy || !conclusion.trim()}>
            {busy ? "Đang lưu..." : "Bỏ qua lượt này"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
