import React, { useCallback, useMemo, useState } from "react";
import {
  AlertBanner,
  Badge,
  Button,
  FormField,
  Modal,
  PageHeader,
  RevealPhoneButton,
  StateView,
  type BadgeTone,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";
import { useBlobUrl } from "../features/useBlobUrl";

type EkycRow = Awaited<ReturnType<ReturnType<typeof useAuth>["api"]["listAdminEkycProfiles"]>>["items"][number];

const STATUS_META: Record<EkycRow["ekyc_status"], { label: string; tone: BadgeTone }> = {
  NONE: { label: "Chưa nộp", tone: "trung-tinh" },
  AUTO_APPROVED: { label: "Xác minh nhanh (QR)", tone: "tot" },
  PENDING_REVIEW: { label: "Chờ duyệt", tone: "cho" },
  APPROVED: { label: "Đã duyệt", tone: "tot" },
  REVOKED: { label: "Đã thu hồi", tone: "xau" },
};

/** Màn hậu kiểm định danh CCCD: duyệt hồ sơ chờ duyệt & thu hồi hồ sơ xác minh nhanh sai lệch. */
export function EkycReviewsPage() {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [statusFilter, setStatusFilter] = useState("");
  const [viewing, setViewing] = useState<EkycRow | null>(null);
  const [revoking, setRevoking] = useState<EkycRow | null>(null);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const res = useResource<{ items: EkycRow[] }>(
    useCallback(() => api.listAdminEkycProfiles({ status: statusFilter || undefined }), [api, statusFilter]),
  );

  async function onApprove(row: EkycRow) {
    setMsg(null);
    await run(async () => {
      try {
        await api.approveAdminEkyc(row.user_id);
        setMsg({ tone: "ok", text: `Đã duyệt hồ sơ định danh của ${row.full_name || row.phone_masked}.` });
        setViewing(null);
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể duyệt hồ sơ định danh.") });
        setViewing(null);
        await res.reload();
      }
    });
  }

  async function onRevoke() {
    if (!revoking || reason.trim().length < 5) {
      setMsg({ tone: "error", text: "Vui lòng nhập lý do thu hồi (tối thiểu 5 ký tự)." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.revokeAdminEkyc(revoking.user_id, reason.trim());
        setMsg({ tone: "ok", text: `Đã thu hồi xác minh CCCD của ${revoking.full_name || revoking.phone_masked}.` });
        setRevoking(null);
        setReason("");
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể thu hồi xác minh.") });
      }
    });
  }

  const items = res.data?.items ?? [];

  return (
    <section className="tb-page" aria-labelledby="ekyc-rev-title">
      <PageHeader
        id="ekyc-rev-title"
        title="Hậu kiểm & Duyệt định danh CCCD"
        subtitle="Duyệt hồ sơ người cao tuổi/nhập tay và hậu kiểm thu hồi hồ sơ xác minh nhanh khi phát hiện sai lệch"
      >
        <select
          className="tb-select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Lọc trạng thái eKYC"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="PENDING_REVIEW">Chờ duyệt</option>
          <option value="AUTO_APPROVED">Xác minh nhanh (QR)</option>
          <option value="APPROVED">Đã duyệt</option>
          <option value="REVOKED">Đã thu hồi</option>
        </select>
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 14 }}>
          <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {res.loading && !res.data ? (
        <StateView kind="loading" />
      ) : res.error ? (
        <StateView kind="error" message={errorText(res.error, "Không tải được danh sách hồ sơ CCCD.")} />
      ) : items.length === 0 ? (
        <StateView kind="empty" title="Chưa có hồ sơ định danh CCCD nào." />
      ) : (
        <table className="tb-table">
          <thead>
            <tr>
              <th>Khách hàng</th>
              <th>Ngày / Năm sinh</th>
              <th>Quê quán</th>
              <th>Ảnh CCCD</th>
              <th>Trạng thái</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {items.map((r) => {
              const meta = STATUS_META[r.ekyc_status] ?? STATUS_META.NONE;
              return (
                <tr key={r.user_id}>
                  <td>
                    <strong>{r.full_name || "Chưa có tên"}</strong>
                    <div className="tb-muted" style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
                      <span>{r.phone_masked}</span>
                      <RevealPhoneButton userId={r.user_id} maskedPhone={r.phone_masked} />
                    </div>
                  </td>
                  <td className="tb-num">{r.birth_date || r.birth_year || "—"}</td>
                  <td>{r.hometown || "—"}</td>
                  <td>
                    {r.has_front_image ? <Badge tone="tot">Có ảnh trước</Badge> : <span className="tb-muted">Chưa có</span>}{" "}
                    {r.has_back_image ? <Badge tone="tot">Có ảnh sau</Badge> : null}
                  </td>
                  <td>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                    {r.ekyc_revoked_reason ? <div className="tb-muted">{r.ekyc_revoked_reason}</div> : null}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {r.ekyc_status === "PENDING_REVIEW" || r.has_front_image || r.has_back_image ? (
                        <Button
                          variant={r.ekyc_status === "PENDING_REVIEW" ? "primary" : "secondary"}
                          disabled={busy}
                          onClick={() => setViewing(r)}
                        >
                          {r.ekyc_status === "PENDING_REVIEW" ? "Xem & duyệt" : "Xem ảnh"}
                        </Button>
                      ) : null}
                      {r.ekyc_status === "AUTO_APPROVED" || r.ekyc_status === "APPROVED" || r.ekyc_status === "PENDING_REVIEW" ? (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setRevoking(r);
                            setReason("");
                          }}
                        >
                          Thu hồi
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {viewing ? (
        <EkycImagesModal row={viewing} busy={busy} onClose={() => setViewing(null)} onApprove={() => void onApprove(viewing)} />
      ) : null}

      {revoking ? (
        <Modal
          title={`Thu hồi xác minh CCCD: ${revoking.full_name || revoking.phone_masked}`}
          busy={busy}
          onClose={() => {
            if (!busy) setRevoking(null);
          }}
        >
          <p className="tb-muted" style={{ marginBottom: 12 }}>
            Thu hồi sẽ đặt lại trạng thái chưa xác thực và gỡ ưu đãi người cao tuổi (nếu có). Thao tác được ghi vào Audit Log.
          </p>
          <FormField id="revoke-ekyc-reason" label="Lý do thu hồi *">
            <textarea
              id="revoke-ekyc-reason"
              className="tb-input"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Ảnh CCCD mờ không đối chiếu được / không khớp họ tên..."
            />
          </FormField>
          <div className="tb-action-bar" style={{ marginTop: 14, justifyContent: "flex-end" }}>
            <Button variant="secondary" disabled={busy} onClick={() => setRevoking(null)}>
              Hủy
            </Button>
            <Button variant="primary" disabled={busy || reason.trim().length < 5} onClick={() => void onRevoke()}>
              Xác nhận thu hồi
            </Button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

/** Ảnh CCCD mặt trước, mặt sau; nút Duyệt chỉ bấm được sau khi ảnh đã hiện. */
function EkycImagesModal({
  row,
  busy,
  onClose,
  onApprove,
}: {
  row: EkycRow;
  busy: boolean;
  onClose: () => void;
  onApprove: () => void;
}) {
  const { api } = useAuth();
  const { user_id, has_front_image, has_back_image } = row;
  const front = useBlobUrl(
    useMemo(() => (has_front_image ? () => api.getAdminEkycImage(user_id, "front") : null), [api, user_id, has_front_image]),
    "Không tải được ảnh mặt trước.",
  );
  const back = useBlobUrl(
    useMemo(() => (has_back_image ? () => api.getAdminEkycImage(user_id, "back") : null), [api, user_id, has_back_image]),
    "Không tải được ảnh mặt sau.",
  );
  const sides = [
    { label: "Mặt trước", has: has_front_image, ...front },
    { label: "Mặt sau", has: has_back_image, ...back },
  ];
  const seen = sides.every((s) => !s.has || s.url);

  return (
    <Modal title={`Ảnh CCCD: ${row.full_name || row.phone_masked}`} busy={busy} onClose={onClose}>
      {sides.map((s) => (
        <div key={s.label} style={{ marginBottom: 12 }}>
          <strong>{s.label}</strong>
          {s.url ? (
            <img src={s.url} alt={`CCCD ${s.label.toLowerCase()}`} style={{ display: "block", maxWidth: "100%", maxHeight: 260 }} />
          ) : (
            <p className="tb-muted">{!s.has ? "Không có ảnh." : (s.error ?? "Đang tải ảnh...")}</p>
          )}
        </div>
      ))}
      <div className="tb-action-bar" style={{ justifyContent: "flex-end" }}>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Đóng
        </Button>
        {row.ekyc_status === "PENDING_REVIEW" ? (
          <Button variant="primary" disabled={busy || !seen} onClick={onApprove}>
            Duyệt
          </Button>
        ) : null}
      </div>
    </Modal>
  );
}
