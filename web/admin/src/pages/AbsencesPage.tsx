import React, { useCallback, useState } from "react";
import type { DispatchShiftItem, Page, ReplacementStaff, StaffAbsenceItem } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, Modal, PageHeader, StateView } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { datesBetween, formatVnDate } from "../features/format";
import { useResource } from "../features/list/useResource";

/** Số ngày đầu của đơn được tìm ca cần người thay. */
const MAX_DAYS = 14;

export function AbsencesPage() {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [statusFilter, setStatusFilter] = useState<string>("PENDING");
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [replaceQueue, setReplaceQueue] = useState<
    Array<{ date: string; shift: DispatchShiftItem; candidates: ReplacementStaff[]; selectedId: string }>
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
        setMsg({ tone: "error", text: errorText(err, "Không thể duyệt đơn nghỉ.") });
      }
    });
  }

  async function onAssignReplacement(shiftId: string, userId: string) {
    if (!userId) return;
    await run(async () => {
      try {
        await api.replaceShiftStaff(shiftId, { user_id: userId });
        setReplaceQueue((prev) => prev.filter((item) => item.shift.id !== shiftId));
        setMsg({ tone: "ok", text: "Đã gán người thay thế cho ca nghỉ." });
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể gán người thay.") });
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
                  {a.from_date} → {a.to_date}
                </td>
                <td>{a.reason ?? "—"}</td>
                <td>
                  <Badge tone={a.status === "APPROVED" ? "tot" : a.status === "REJECTED" ? "xau" : "cho"}>{a.status}</Badge>
                </td>
                <td>
                  {a.status === "PENDING" ? (
                    <div style={{ display: "flex", gap: 8 }}>
                      <Button variant="primary" disabled={busy} onClick={() => void onApprove(a)}>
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
      )}

      {replaceQueue.length > 0 ? (
        <Modal
          title="Chọn người thay thế cho ca bị ảnh hưởng"
          busy={busy}
          onClose={() => setReplaceQueue([])}
        >
          <p className="tb-muted" style={{ marginBottom: 12 }}>
            Đơn xin nghỉ đã được duyệt. Chọn nhân viên thay thế ngay cho các ca bên dưới (tìm tối đa {MAX_DAYS} ngày đầu của đơn):
          </p>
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
                {entry.candidates.length === 0 ? (
                  <p className="tb-muted">Chưa có nhân viên rảnh phù hợp, hãy xử lý tại Điều độ.</p>
                ) : (
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <select
                      className="tb-select"
                      value={entry.selectedId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setReplaceQueue((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, selectedId: val } : x)),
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
                      disabled={busy || !entry.selectedId}
                      onClick={() => void onAssignReplacement(entry.shift.id, entry.selectedId)}
                    >
                      Gán thay
                    </Button>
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
