import React, { useCallback, useState } from "react";
import type { DispatchShiftItem, Page, ReplacementStaff, StaffAbsenceItem } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, ConfirmModal, FormField, Modal, PageHeader, StateView } from "../components";
import { AttachmentGallery } from "../features/attachments/AttachmentGallery";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText, softConstraintDetail } from "../features/errors";
import { datesBetween, formatVnDate } from "../features/format";
import { useResource } from "../features/list/useResource";

const STATUS_LABELS: Record<StaffAbsenceItem["status"], string> = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Từ chối",
  CANCELLED: "Đã rút",
  EXPIRED: "Hết hạn",
};

/** Số ngày đầu của đơn được tìm ca cần người thay. */
const MAX_DAYS = 14;

export function AbsencesPage() {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [statusFilter, setStatusFilter] = useState<string>("PENDING");
  const [approveTarget, setApproveTarget] = useState<StaffAbsenceItem | null>(null);
  const [attachmentTarget, setAttachmentTarget] = useState<StaffAbsenceItem | null>(null);
  const loadAbsenceAttachment = useCallback(
    (attachmentId: string) => api.getAdminAbsenceAttachment(attachmentTarget?.id ?? "", attachmentId),
    [api, attachmentTarget?.id],
  );
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [replaceQueue, setReplaceQueue] = useState<
    Array<{
      date: string;
      shift: DispatchShiftItem;
      candidates: ReplacementStaff[];
      selectedId: string;
      softWarning?: string | null;
      overrideReason?: string;
    }>
  >([]);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const res = useResource<Page<StaffAbsenceItem>>(
    useCallback(() => api.listAdminAbsences({ status: statusFilter || undefined }), [api, statusFilter]),
  );

  async function onApprove(absence: StaffAbsenceItem) {
    setMsg(null);
    await run(async () => {
      try {
        const out = await api.reviewAdminAbsence(absence.id, { decision: "APPROVED" });
        setApproveTarget(null);
        setMsg({ tone: "ok", text: `Đã duyệt đơn nghỉ (${out.affected_shifts} ca chuyển sang cần người thay).` });
        await res.reload();
        if (out.affected_shifts > 0) {
          try {
            const needed: Array<{ date: string; shift: DispatchShiftItem }> = [];
            for (const date of datesBetween(absence.from_date, absence.to_date, MAX_DAYS)) {
              const disp = await api.getDispatchToday({ date });
              for (const shift of disp.items) {
                if (shift.status === "NEEDS_REPLACEMENT" && shift.user_id === absence.user_id) needed.push({ date, shift });
              }
            }
            const loaded = await Promise.all(
              needed.map(async ({ date, shift }) => {
                const repl = await api.listShiftReplacements(shift.id);
                return {
                  date,
                  shift,
                  candidates: repl.items,
                  selectedId: repl.items[0]?.id ?? "",
                };
              }),
            );
            if (loaded.length > 0) setReplaceQueue(loaded);
          } catch {
            // Không chặn nếu không tải được gợi ý người thay
          }
        }
      } catch (err) {
        setApproveTarget(null);
        setMsg({ tone: "error", text: errorText(err, "Không thể duyệt đơn nghỉ.") });
      }
    });
  }

  async function onAssignReplacement(shiftId: string, userId: string, overrideReason?: string) {
    if (!userId) return;
    await run(async () => {
      try {
        await api.replaceShiftStaff(shiftId, {
          user_id: userId,
          override_reason: overrideReason?.trim() || undefined,
        });
        setReplaceQueue((prev) => prev.filter((item) => item.shift.id !== shiftId));
        setMsg({ tone: "ok", text: "Đã gán người thay thế cho ca nghỉ." });
      } catch (err) {
        const soft = softConstraintDetail(err);
        if (soft) {
          setReplaceQueue((prev) =>
            prev.map((item) =>
              item.shift.id === shiftId ? { ...item, softWarning: soft } : item,
            ),
          );
        } else {
          setMsg({ tone: "error", text: errorText(err, "Không thể gán người thay.") });
        }
      }
    });
  }

  async function onReject() {
    if (!rejectId || !rejectReason.trim()) {
      setMsg({ tone: "error", text: "Vui lòng nhập lý do từ chối." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.reviewAdminAbsence(rejectId, { decision: "REJECTED", reject_reason: rejectReason.trim() });
        setMsg({ tone: "ok", text: "Đã từ chối đơn xin nghỉ." });
        setRejectId(null);
        setRejectReason("");
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể từ chối đơn nghỉ.") });
      }
    });
  }

  const items = res.data?.items ?? [];

  return (
    <section className="tb-page" aria-labelledby="ad3-title">
      <PageHeader id="ad3-title" title="Duyệt đơn xin nghỉ" subtitle="Đơn gửi dưới 24 giờ được gắn nhãn Gấp và ưu tiên lên đầu">
        <select className="tb-input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Lọc trạng thái">
          <option value="PENDING">Chờ duyệt</option>
          <option value="APPROVED">Đã duyệt</option>
          <option value="REJECTED">Từ chối</option>
          <option value="">Tất cả</option>
        </select>
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {rejectId ? (
        <div className="tb-card" style={{ marginBottom: 20, padding: 20 }}>
          <FormField id="ad3-rr" label="Lý do từ chối">
            <input id="ad3-rr" className="tb-input" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Bắt buộc nhập..." />
          </FormField>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <Button variant="primary" disabled={busy} onClick={() => void onReject()}>
              Xác nhận từ chối
            </Button>
            <Button variant="secondary" onClick={() => setRejectId(null)}>
              Hủy
            </Button>
          </div>
        </div>
      ) : null}

      {res.loading && !res.data ? (
        <StateView kind="loading" />
      ) : res.error ? (
        <StateView kind="error" message={errorText(res.error, "Không tải được danh sách đơn nghỉ.")} />
      ) : items.length === 0 ? (
        <StateView kind="empty" message="Không có đơn xin nghỉ nào." />
      ) : (
        <div className="tb-table-wrap">
          <table className="tb-table">
            <thead>
              <tr>
                <th>Nhân viên</th>
                <th>Loại</th>
                <th>Từ – đến ngày</th>
                <th>Lý do</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.user_name}</strong>{" "}
                    {a.urgent ? <Badge tone="xau">Gấp</Badge> : null}
                  </td>
                  <td>{a.kind === "SICK" ? "Nghỉ ốm" : a.kind === "ANNUAL" ? "Nghỉ phép" : "Việc riêng"}</td>
                  <td className="tb-num">
                    {formatVnDate(a.from_date)} → {formatVnDate(a.to_date)}
                  </td>
                  <td>
                    <div>{a.reason ?? "—"}</div>
                    {a.attachments && a.attachments.length > 0 ? (
                      <div style={{ marginTop: 4 }}>
                        <Button variant="secondary" onClick={() => setAttachmentTarget(a)}>
                          Xem {a.attachments.length} ảnh
                        </Button>
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <Badge
                      tone={
                        a.status === "APPROVED"
                          ? "tot"
                          : a.status === "REJECTED"
                            ? "xau"
                            : a.status === "PENDING"
                              ? "cho"
                              : "trung-tinh"
                      }
                    >
                      {STATUS_LABELS[a.status] ?? a.status}
                    </Badge>
                  </td>
                  <td>
                    {a.status === "PENDING" ? (
                      <div style={{ display: "flex", gap: 8 }}>
                        <Button variant="secondary" disabled={busy} onClick={() => setApproveTarget(a)}>
                          Duyệt
                        </Button>
                        <Button variant="secondary" disabled={busy} onClick={() => setRejectId(a.id)}>
                          Từ chối
                        </Button>
                      </div>
                    ) : (
                      <span className="tb-muted">{a.reject_reason ?? "Đã xử lý"}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {attachmentTarget ? (
        <Modal
          title={`Ảnh đính kèm · ${attachmentTarget.user_name}`}
          busy={false}
          onClose={() => setAttachmentTarget(null)}
        >
          <AttachmentGallery
            attachments={attachmentTarget.attachments}
            loadBlob={loadAbsenceAttachment}
            label="Ảnh đính kèm đơn xin nghỉ"
          />
        </Modal>
      ) : null}

      <ConfirmModal
        open={approveTarget !== null}
        title="Duyệt đơn xin nghỉ này?"
        description={
          approveTarget
            ? `Duyệt đơn nghỉ của ${approveTarget.user_name} từ ${formatVnDate(approveTarget.from_date)} đến ${formatVnDate(approveTarget.to_date)}.${
                approveTarget.affected_shifts_count !== undefined
                  ? approveTarget.affected_shifts_count > 0
                    ? ` ${approveTarget.affected_shifts_count} ca làm sẽ chuyển sang Cần người thay.`
                    : " Hiện chưa có ca làm nào bị ảnh hưởng."
                  : ""
              }`
            : ""
        }
        confirmLabel="Xác nhận duyệt"
        busy={busy}
        onCancel={() => setApproveTarget(null)}
        onConfirm={() => {
          if (approveTarget) void onApprove(approveTarget);
        }}
      />

      {replaceQueue.length > 0 ? (
        <Modal
          title="Chọn người thay thế cho ca bị ảnh hưởng"
          busy={busy}
          onClose={() => setReplaceQueue([])}
        >
          <p className="tb-muted" style={{ marginBottom: 12 }}>
            Đơn xin nghỉ đã được duyệt. Chọn nhân viên thay thế ngay cho các ca bên dưới (tìm tối đa {MAX_DAYS} ngày đầu của đơn):
          </p>
          {msg?.tone === "error" ? <AlertBanner tone="error">{msg.text}</AlertBanner> : null}
          <div style={{ display: "grid", gap: 12 }}>
            {replaceQueue.map((entry, idx) => (
              <div key={entry.shift.id} className="tb-card" style={{ padding: 12 }}>
                <div style={{ marginBottom: 8 }}>
                  <strong>
                    {formatVnDate(entry.date)} ·{" "}
                    {entry.shift.route ? `Tuyến ${entry.shift.route.ref}` : "Quầy"} ·{" "}
                    {entry.shift.vehicle_plate ?? "Ca"}
                  </strong>
                </div>
                {entry.softWarning ? (
                  <div style={{ marginBottom: 8 }}>
                    <AlertBanner tone="warn">{entry.softWarning}</AlertBanner>
                  </div>
                ) : null}
                {entry.candidates.length === 0 ? (
                  <p className="tb-muted">Chưa có nhân viên rảnh phù hợp, hãy xử lý tại Điều độ.</p>
                ) : (
                  <div style={{ display: "grid", gap: 8 }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <select
                        className="tb-select"
                        value={entry.selectedId}
                        onChange={(e) => {
                          const val = e.target.value;
                          setReplaceQueue((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, selectedId: val, softWarning: null } : x)),
                          );
                        }}
                      >
                        {entry.candidates.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.full_name}
                          </option>
                        ))}
                      </select>
                      <Button
                        variant="primary"
                        disabled={
                          busy ||
                          !entry.selectedId ||
                          (Boolean(entry.softWarning) && !(entry.overrideReason ?? "").trim())
                        }
                        onClick={() => void onAssignReplacement(entry.shift.id, entry.selectedId, entry.overrideReason)}
                      >
                        {entry.softWarning ? "Vẫn gán kèm lý do" : "Gán thay"}
                      </Button>
                    </div>
                    {entry.softWarning ? (
                      <FormField id={`abs-ov-${entry.shift.id}`} label="Lý do ghi đè ràng buộc mềm *">
                        <input
                          id={`abs-ov-${entry.shift.id}`}
                          className="tb-input"
                          value={entry.overrideReason ?? ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            setReplaceQueue((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, overrideReason: val } : x)),
                            );
                          }}
                          placeholder="Nhập lý do để lưu dù vi phạm ngưỡng"
                        />
                      </FormField>
                    ) : null}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="tb-action-bar" style={{ marginTop: 14, justifyContent: "flex-end" }}>
            <Button variant="secondary" onClick={() => setReplaceQueue([])}>
              Đóng
            </Button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
