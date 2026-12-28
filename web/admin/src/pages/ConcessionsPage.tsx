import React, { useCallback, useMemo, useState } from "react";
import type { ConcessionApplication } from "@ticketbus/api-client";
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
import { useBlobUrl } from "../features/useBlobUrl";

const TABS: Array<{ value: ConcessionApplication["status"]; label: string }> = [
  { value: "SUBMITTED", label: "Chờ duyệt" },
  { value: "APPROVED", label: "Đã duyệt" },
  { value: "REJECTED", label: "Từ chối" },
];

export function ConcessionsPage() {
  const { api } = useAuth();
  const [status, setStatus] = useState<ConcessionApplication["status"]>("SUBMITTED");
  const [selected, setSelected] = useState<ConcessionApplication | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { busy, run } = useAsyncAction();

  const list = usePagedList<ConcessionApplication>(
    useCallback(
      (cursor) => api.listAdminConcessionApplications({ status, limit: PAGE_SIZE, cursor }),
      [api, status],
    ),
  );

  const activeItem = selected ?? list.items[0] ?? null;
  const docId = activeItem?.has_document ? activeItem.id : null;
  const cccdId = activeItem?.has_cccd_document ? activeItem.id : null;
  // Tải ảnh giấy tờ qua API có kiểm quyền (Blob URL), không dùng URL công khai
  const { url: docUrl, error: docErr } = useBlobUrl(
    useMemo(() => (docId ? () => api.getAdminConcessionDocument(docId) : null), [api, docId]),
    "Không tải được ảnh giấy tờ.",
  );
  const cccd = useBlobUrl(
    useMemo(() => (cccdId ? () => api.getAdminConcessionCccdDocument(cccdId) : null), [api, cccdId]),
    "Không tải được ảnh CCCD.",
  );

  async function decide(decision: "APPROVED" | "REJECTED") {
    if (!activeItem) return;
    if (decision === "REJECTED" && !rejectReason.trim()) {
      setMsg({ tone: "error", text: "Bắt buộc nhập lý do từ chối." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.reviewAdminConcessionApplication(activeItem.id, {
          decision,
          reject_reason: decision === "REJECTED" ? rejectReason.trim() : null,
        });
        setMsg({
          tone: "ok",
          text: decision === "APPROVED" ? "Đã duyệt hồ sơ HSSV." : "Đã từ chối hồ sơ HSSV.",
        });
        setRejecting(false);
        setRejectReason("");
        setSelected(null);
        await list.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không xử lý được hồ sơ.") });
      }
    });
  }

  const cols: Column<ConcessionApplication>[] = [
    {
      key: "user",
      header: "Khách",
      width: 180,
      render: (r) => (
        <div>
          <strong>{r.full_name || r.user_id.slice(0, 8)}</strong>
          {r.phone_masked ? (
            <div className="tb-muted" style={{ fontSize: 12 }}>
              {r.phone_masked}
            </div>
          ) : null}
        </div>
      ),
    },
    { key: "school", header: "Trường", width: 180, render: (r) => r.school },
    { key: "year", header: "Năm học", width: 110, render: (r) => r.school_year },
    { key: "at", header: "Gửi lúc", width: 130, render: (r) => formatDayTime(r.created_at) },
    {
      key: "act",
      header: "",
      width: 90,
      align: "right",
      render: (r) => (
        <Button size="table" variant={activeItem?.id === r.id ? "primary" : "secondary"} onClick={() => setSelected(r)}>
          Xem
        </Button>
      ),
    },
  ];

  return (
    <section className="tb-page" aria-labelledby="ac2-title">
      <PageHeader
        id="ac2-title"
        title="Hồ sơ ưu đãi HSSV"
        subtitle={`${list.items.length} hồ sơ`}
      >
        <Tabs label="Trạng thái hồ sơ" items={TABS} value={status} onChange={(v) => { setStatus(v); setSelected(null); }} />
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      <div className="tb-split-2" style={{ alignItems: "start" }}>
        <ListState
          list={{ ...list, loading: list.loading && !list.items.length }}
          emptyTitle="Không có hồ sơ HSSV nào."
        >
          <DataTable className="tb-table--r68" columns={cols} rows={list.items} caption="Danh sách hồ sơ HSSV" />
        </ListState>

        {activeItem ? (
          <div style={{ background: "var(--mau-trang-nga)", borderRadius: 20, padding: 24, border: "1px solid var(--mau-duong-ke)" }}>
            <div
              style={{
                background: "var(--mau-xanh-dong-co)",
                color: "var(--mau-trang-nga)",
                border: "1.5px solid var(--mau-vang-dong)",
                borderRadius: 16,
                minHeight: 210,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
                marginBottom: 20,
              }}
            >
              {docUrl ? (
                <img src={docUrl} alt="Ảnh thẻ sinh viên" style={{ maxWidth: "100%", maxHeight: 320, objectFit: "contain" }} />
              ) : docErr ? (
                <span style={{ padding: 16, textAlign: "center" }}>Không mở được ảnh giấy tờ của hồ sơ này. Từ chối kèm lý do để khách gửi lại ảnh.</span>
              ) : (
                <span style={{ padding: 16, textAlign: "center" }}>
                  {activeItem.has_document ? "Đang tải ảnh giấy tờ..." : "Hồ sơ không có ảnh đính kèm."}
                </span>
              )}
            </div>

            {activeItem.has_cccd_document ? (
              <div style={{ marginBottom: 20 }}>
                <strong>Ảnh CCCD đối chiếu</strong>
                {cccd.url ? (
                  <img src={cccd.url} alt="Ảnh CCCD đối chiếu" style={{ display: "block", maxWidth: "100%", maxHeight: 320 }} />
                ) : (
                  <p className="tb-muted">{cccd.error ?? "Đang tải ảnh CCCD..."}</p>
                )}
              </div>
            ) : null}

            <div style={{ display: "grid", gap: 10, marginBottom: 20 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="tb-muted">Khách hàng</span>
                <strong>{activeItem.full_name || activeItem.user_id.slice(0, 8)}</strong>
              </div>
              {activeItem.phone_masked ? (
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="tb-muted">Số điện thoại</span>
                  <strong className="tb-num">{activeItem.phone_masked}</strong>
                </div>
              ) : null}
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="tb-muted">Trường khách khai</span>
                <strong>{activeItem.school}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="tb-muted">Năm học</span>
                <strong>{activeItem.school_year}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="tb-muted">Trạng thái</span>
                <Badge tone={activeItem.status === "APPROVED" ? "tot" : activeItem.status === "REJECTED" ? "xau" : "cho"}>
                  {activeItem.status === "SUBMITTED" ? "Chờ duyệt" : activeItem.status === "APPROVED" ? "Đã duyệt" : "Từ chối"}
                </Badge>
              </div>
              {activeItem.reject_reason ? (
                <p className="tb-muted" style={{ color: "var(--mau-tu-choi)" }}>
                  Lý do từ chối: {activeItem.reject_reason}
                </p>
              ) : null}
            </div>

            {activeItem.status === "SUBMITTED" ? (
              <div style={{ display: "flex", gap: 12, justifyContent: "flex-end" }}>
                <Button variant="secondary" disabled={busy} onClick={() => setRejecting(true)}>
                  Từ chối, ghi lý do
                </Button>
                <Button variant="primary" disabled={busy} onClick={() => void decide("APPROVED")}>
                  Duyệt hồ sơ
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {rejecting ? (
        <Modal title="Từ chối hồ sơ HSSV" busy={busy} onClose={() => setRejecting(false)}>
          <FormField id="ac2-reject" label="Lý do từ chối, bắt buộc">
            <input
              id="ac2-reject"
              className="tb-input"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </FormField>
          <div className="tb-modal-actions">
            <Button variant="secondary" disabled={busy} onClick={() => setRejecting(false)}>
              Hủy
            </Button>
            <Button disabled={busy || !rejectReason.trim()} onClick={() => void decide("REJECTED")}>
              Xác nhận từ chối
            </Button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
