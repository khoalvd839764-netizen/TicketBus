import React, { useCallback, useState } from "react";
import type { Page, StaffAbsenceItem } from "@ticketbus/api-client";
import { AlertBanner, Badge, Button, FormField, PageHeader, StateView } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";

export function AbsencesPage() {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [statusFilter, setStatusFilter] = useState<string>("PENDING");
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const res = useResource<Page<StaffAbsenceItem>>(
    useCallback(() => api.listAdminAbsences({ status: statusFilter || undefined }), [api, statusFilter]),
  );

  async function onApprove(id: string) {
    setMsg(null);
    await run(async () => {
      try {
        const out = await api.reviewAdminAbsence(id, { decision: "APPROVED" });
        setMsg({ tone: "ok", text: `Đã duyệt đơn nghỉ (${out.affected_shifts} ca chuyển sang cần người thay).` });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể duyệt đơn nghỉ.") });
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
                      <Button variant="primary" disabled={busy} onClick={() => void onApprove(a.id)}>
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
    </section>
  );
}
