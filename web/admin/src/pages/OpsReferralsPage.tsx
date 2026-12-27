import React, { useCallback, useState } from "react";
import type { OpsReferralItem, OpsReferralKind } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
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
import { formatDayTime } from "../features/format";
import { PAGE_SIZE, usePagedList } from "../features/list/usePagedList";

const KIND_VI: Record<OpsReferralKind, string> = {
  FARE: "Bảng giá",
  STOP: "Trạm dừng",
  SCHEDULE: "Lịch chạy",
};

const TABS: Array<{ value: "" | "OPEN" | "ANSWERED"; label: string }> = [
  { value: "OPEN", label: "Chờ trả lời" },
  { value: "ANSWERED", label: "Đã trả lời" },
  { value: "", label: "Tất cả" },
];

export function OpsReferralsPage() {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [status, setStatus] = useState<"" | "OPEN" | "ANSWERED">("OPEN");
  const [answering, setAnswering] = useState<OpsReferralItem | null>(null);
  const [answerText, setAnswerText] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const list = usePagedList<OpsReferralItem>(
    useCallback(
      (cursor) =>
        api.listOpsReferrals({
          status: status || undefined,
          limit: PAGE_SIZE,
          cursor,
        }),
      [api, status],
    ),
  );

  const cols: Column<OpsReferralItem>[] = [
    { key: "num", header: "Khiếu nại", width: 100, render: (r) => <strong className="tb-num">#{r.complaint_number}</strong> },
    { key: "route", header: "Tuyến", width: 180, render: (r) => `Tuyến ${r.route_ref} — ${r.route_name}` },
    { key: "kind", header: "Loại", width: 110, render: (r) => KIND_VI[r.kind] ?? r.kind },
    {
      key: "note",
      header: "Ghi chú và câu trả lời",
      width: 320,
      render: (r) => (
        <div style={{ display: "grid", gap: 4 }}>
          <span>{r.note}</span>
          {r.answer ? (
            <span className="tb-muted" style={{ fontSize: 12 }}>
              <strong>Đã trả lời:</strong> {r.answer}
            </span>
          ) : null}
        </div>
      ),
    },
    { key: "at", header: "Lúc chuyển", width: 130, render: (r) => formatDayTime(r.created_at) },
    {
      key: "status",
      header: "Trạng thái",
      width: 120,
      render: (r) => (
        <Badge tone={r.status === "ANSWERED" ? "tot" : "cho"}>
          {r.status === "ANSWERED" ? "Đã trả lời" : "Chờ trả lời"}
        </Badge>
      ),
    },
    {
      key: "act",
      header: "",
      width: 110,
      align: "right",
      render: (r) =>
        r.status === "OPEN" ? (
          <Button
            size="table"
            variant="primary"
            onClick={() => {
              setAnswering(r);
              setAnswerText("");
              setMsg(null);
            }}
          >
            Trả lời
          </Button>
        ) : null,
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="ops-ref-title">
      <PageHeader
        id="ops-ref-title"
        title="Việc chuyển từ Vé và khách hàng"
        subtitle="Xác minh bảng giá, trạm dừng hoặc lịch chạy của tuyến; không chứa thông tin cá nhân khách hàng"
      >
        <Tabs label="Trạng thái" items={TABS} value={status} onChange={setStatus} />
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      <ListState
        list={{ ...list, loading: list.loading && !list.items.length }}
        emptyTitle="Không có yêu cầu nào trong mục này."
      >
        <DataTable className="tb-table--r68" columns={cols} rows={list.items} caption="Danh sách việc chuyển từ CSKH" />
      </ListState>

      {answering ? (
        <Modal
          title={`Trả lời xác minh — Khiếu nại #${answering.complaint_number}`}
          description={`Tuyến ${answering.route_ref} · ${KIND_VI[answering.kind]}. Câu trả lời chỉ gửi một lần về cho Vé và khách hàng.`}
          busy={busy}
          onClose={() => setAnswering(null)}
        >
          <p style={{ marginTop: 0 }}>
            <strong>Ghi chú nhận được:</strong> {answering.note}
          </p>
          <FormField id="ops-ref-answer" label="Câu trả lời (bắt buộc)">
            <textarea
              id="ops-ref-answer"
              className="tb-input"
              rows={3}
              value={answerText}
              onChange={(e) => setAnswerText(e.target.value)}
              placeholder="Ghi rõ kết quả kiểm tra bảng giá, trạm hoặc lịch chạy..."
            />
          </FormField>
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setAnswering(null)}>
              Hủy
            </Button>
            <Button
              variant="primary"
              disabled={busy || !answerText.trim()}
              onClick={() =>
                void run(async () => {
                  setMsg(null);
                  try {
                    await api.answerOpsReferral(answering.id, answerText.trim());
                    setAnswering(null);
                    setMsg({ tone: "ok", text: "Đã gửi câu trả lời cho Vé và khách hàng." });
                    await list.reload();
                  } catch (err) {
                    setMsg({ tone: "error", text: errorText(err, "Không thể gửi câu trả lời.") });
                  }
                })
              }
            >
              {busy ? "Đang gửi..." : "Gửi câu trả lời"}
            </Button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
