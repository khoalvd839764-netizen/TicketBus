import React, { useCallback, useMemo, useState } from "react";
import {
  AlertBanner,
  Badge,
  Button,
  FormField,
  Modal,
  PageHeader,
  paginate,
  Pagination,
  RevealPhoneButton,
  StateView,
  type BadgeTone,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatRecent, formatVnDate } from "../features/format";
import { useResource } from "../features/list/useResource";
import { useBlobUrl } from "../features/useBlobUrl";

type EkycRow = Awaited<ReturnType<ReturnType<typeof useAuth>["api"]["listAdminEkycProfiles"]>>["items"][number];

const STATUS_META: Record<EkycRow["ekyc_status"], { label: string; tone: BadgeTone }> = {
  NONE: { label: "Chưa nộp", tone: "trung-tinh" },
  AUTO_APPROVED: { label: "Xác minh nhanh (QR)", tone: "tot" },
  PENDING_REVIEW: { label: "Chờ duyệt", tone: "cho" },
  APPROVED: { label: "Đã duyệt", tone: "tot" },
  REVOKED: { label: "Chờ khách bổ sung", tone: "xau" },
};
const RESUBMITTED: { label: string; tone: BadgeTone } = { label: "Đã bổ sung, chờ duyệt lại", tone: "cho" };

/** Màn hậu kiểm định danh CCCD: duyệt hồ sơ chờ duyệt & thu hồi hồ sơ xác minh nhanh sai lệch. */
export function EkycReviewsPage() {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const [statusFilter, setStatusFilter] = useState("PENDING_REVIEW");
  const [page, setPage] = useState(1);
  const [viewing, setViewing] = useState<EkycRow | null>(null);
  const [revoking, setRevoking] = useState<EkycRow | null>(null);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const res = useResource<{ items: EkycRow[]; total?: number }>(
    useCallback(() => api.listAdminEkycProfiles({ status: statusFilter || undefined }), [api, statusFilter]),
  );

  async function onApprove(row: EkycRow) {
    setMsg(null);
    await run(async () => {
      try {
        await api.approveAdminEkyc(row.user_id, row.submitted_at);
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
      setMsg({ tone: "error", text: "Vui lòng nhập lý do (tối thiểu 5 ký tự)." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.revokeAdminEkyc(revoking.user_id, reason.trim());
        const who = revoking.full_name || revoking.phone_masked;
        setMsg({
          tone: "ok",
          text: asking ? `Đã báo ${who} bổ sung hồ sơ.` : `Đã thu hồi xác minh CCCD của ${who}. App đã báo khách gửi lại.`,
        });
        setRevoking(null);
        setReason("");
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể thu hồi xác minh.") });
      }
    });
  }

  const asking = revoking?.ekyc_status === "PENDING_REVIEW";
  const items = res.data?.items ?? [];
  const ekycPage = paginate(items, page, 20);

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
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Lọc trạng thái eKYC"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="PENDING_REVIEW">Mọi hồ sơ chờ duyệt</option>
          <option value="RESUBMITTED">Đã bổ sung, chờ duyệt lại</option>
          <option value="AUTO_APPROVED">Xác minh nhanh (QR)</option>
          <option value="APPROVED">Đã duyệt</option>
          <option value="REVOKED">Chờ khách bổ sung</option>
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
        <>
          <div className="tb-table-wrap">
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
                {ekycPage.pageItems.map((r) => {
                  const meta = r.resubmitted ? RESUBMITTED : STATUS_META[r.ekyc_status] ?? STATUS_META.NONE;
                  return (
                    <tr key={r.user_id}>
                      <td>
                        <strong>{r.full_name || "Chưa có tên"}</strong>
                        <div className="tb-muted" style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
                          <span>{r.phone_masked}</span>
                          <RevealPhoneButton userId={r.user_id} maskedPhone={r.phone_masked} />
                        </div>
                      </td>
                      <td className="tb-num">{r.birth_date ? formatVnDate(r.birth_date) : r.birth_year || "—"}</td>
                      <td>{r.hometown || "—"}</td>
                      <td>
                        {r.has_front_image ? <Badge tone="tot">Có ảnh trước</Badge> : <span className="tb-muted">Chưa có</span>}{" "}
                        {r.has_back_image ? <Badge tone="tot">Có ảnh sau</Badge> : null}
                      </td>
                      <td>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                        {r.ekyc_revoked_reason ? (
                          <div className="tb-muted">
                            {r.resubmitted ? "Lần trước: " : "Lý do: "}
                            {r.ekyc_revoked_reason}
                          </div>
                        ) : null}
                        {r.submitted_at ? <div className="tb-muted">Gửi {formatRecent(r.submitted_at)}</div> : null}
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
                              {r.ekyc_status === "PENDING_REVIEW" ? "Yêu cầu bổ sung" : "Thu hồi"}
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={ekycPage.currentPage}
            totalItems={items.length}
            pageSize={20}
            onPageChange={setPage}
            label="Phân trang hồ sơ định danh CCCD"
          />
          {(res.data?.total ?? 0) > items.length ? (
            <p className="tb-muted" style={{ marginTop: 8 }}>
              Chỉ hiện {items.length} trong {res.data?.total} hồ sơ. Lọc theo trạng thái, hoặc tìm đúng khách ở "Khách và thẻ".
            </p>
          ) : null}
        </>
      )}

      {viewing ? (
        <EkycImagesModal row={viewing} busy={busy} onClose={() => setViewing(null)} onApprove={() => void onApprove(viewing)} />
      ) : null}

      {revoking ? (
        <Modal
          title={`${asking ? "Yêu cầu bổ sung hồ sơ" : "Thu hồi xác minh CCCD"}: ${revoking.full_name || revoking.phone_masked}`}
          busy={busy}
          onClose={() => {
            if (!busy) setRevoking(null);
          }}
        >
          <p className="tb-muted" style={{ marginBottom: 12 }}>
            Khách thấy lý do này trên Trang chủ của app và gửi lại hồ sơ. Ưu đãi người cao tuổi (nếu có) bị gỡ tới khi duyệt lại.
          </p>
          <FormField id="revoke-ekyc-reason" label={asking ? "Cần khách bổ sung gì *" : "Lý do thu hồi *"}>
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
              {asking ? "Gửi yêu cầu" : "Xác nhận thu hồi"}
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
      {row.resubmitted ? (
        <AlertBanner tone="warn">Khách đã bổ sung. Lý do lần trước: {row.ekyc_revoked_reason}</AlertBanner>
      ) : null}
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
