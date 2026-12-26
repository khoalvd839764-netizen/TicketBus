import React, { useCallback, useState } from "react";
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmModal,
  LoadError,
  PageHeader,
  RolePermissionPanel,
  StateView,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { formatRoleGrants, userStatusMeta } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { ensureMaskedPhone, formatRecent, lowerFirst } from "../features/format";
import { useResource } from "../features/list/useResource";
import { LoginHistory } from "../features/staff/LoginHistory";

export function CompanyStaffDetailPage({
  userId,
  onNavigate,
}: {
  userId: string;
  onNavigate: (path: string) => void;
}) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const res = useResource(useCallback(() => api.getAdminUser(userId), [api, userId]));
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [dialog, setDialog] = useState<"confirm" | "reject" | null>(null);

  const user = res.data;
  if (!user) {
    return res.error ? (
      <LoadError error={res.error} onRetry={() => void res.reload()} />
    ) : (
      <StateView kind="loading" />
    );
  }
  const status = userStatusMeta(user.status, true);

  async function decide(call: () => Promise<unknown>, ok: string, fallback: string) {
    setMsg(null);
    await run(async () => {
      try {
        await call();
        setMsg({ tone: "ok", text: ok });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, fallback) });
      }
      setDialog(null);
    });
  }

  const rows: Array<[string, React.ReactNode]> = [
    ["Vai trò, do IT đơn vị đặt", formatRoleGrants(user.roles)],
    ["Số điện thoại", ensureMaskedPhone(user.phone)],
    ["Giờ làm tuần này", user.week_hours !== null ? `${user.week_hours} giờ` : "—"],
    [
      "Đăng nhập gần nhất",
      [formatRecent(user.last_login_at), user.last_login_device].filter(Boolean).join(", "),
    ],
    ["Trạng thái", <Badge tone={status.tone}>{status.label}</Badge>],
  ];

  return (
    <section className="tb-page" aria-labelledby="ad5-title">
      <PageHeader
        id="ad5-title"
        title={user.full_name || user.username}
        subtitle={user.company_name || "Đơn vị của bạn"}
      />

      <div className="tb-split">
        <div>
          <dl className="tb-detail-list">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="tb-muted tb-bottom">
            Vai trò sai hoặc cần mở khóa thì gửi yêu cầu cho IT đơn vị.
          </p>
        </div>

        {user.pending_phone ? (
          <RolePermissionPanel
            heading="Chờ bạn xác nhận"
            sections={[{ title: "Đổi số điện thoại", items: [] }]}
          >
            <p className="tb-phone-swap tb-num">
              <span>{ensureMaskedPhone(user.phone)}</span>
              <span aria-hidden="true">›</span>
              <span className="tb-sr-only">đổi thành</span>
              <span>{ensureMaskedPhone(user.pending_phone)}</span>
            </p>
            <p>
              {user.pending_phone_requested_by_name ?? "IT đơn vị"}, IT đơn vị, đề nghị lúc{" "}
              {lowerFirst(formatRecent(user.pending_phone_requested_at))}.
            </p>
            <p>
              <strong>
                Hỏi trực tiếp nhân viên trước khi xác nhận. Link đặt lại mật khẩu sẽ gửi tới số mới.
              </strong>
            </p>
            <div className="tb-panel-actions">
              <Button
                variant="amber"
                size="lg"
                fullWidth
                disabled={busy}
                onClick={() => setDialog("confirm")}
              >
                Xác nhận số mới
              </Button>
              <Button
                variant="dark-outline"
                size="lg"
                fullWidth
                disabled={busy}
                onClick={() => setDialog("reject")}
              >
                Từ chối
              </Button>
            </div>
          </RolePermissionPanel>
        ) : null}
      </div>

      <LoginHistory userId={user.id} />

      <div className="tb-bottom">
        {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}
        <div className="tb-action-bar">
          {user.status === "ACTIVE" ? (
            <Button
              size="lg"
              variant="danger"
              onClick={() => onNavigate(`/company/staff/${user.id}/lock`)}
            >
              Khóa khẩn cấp
            </Button>
          ) : null}
          <div className="tb-action-group tb-action-group--end">
            <Button size="lg" variant="secondary" onClick={() => onNavigate("/company/staff")}>
              Quay lại danh sách
            </Button>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={dialog === "confirm"}
        title="Xác nhận số điện thoại mới?"
        description={`Đổi từ ${ensureMaskedPhone(user.phone)} sang ${ensureMaskedPhone(user.pending_phone)}. Link đặt lại mật khẩu sau này sẽ gửi tới số mới.`}
        confirmLabel="Xác nhận số mới"
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() =>
          void decide(
            () => api.confirmAdminPhoneChange(userId),
            "Đã xác nhận đổi số điện thoại.",
            "Không xác nhận được số mới.",
          )
        }
      />
      <ConfirmModal
        open={dialog === "reject"}
        title="Từ chối đổi số điện thoại?"
        description="Ghi rõ lý do để lưu nhật ký."
        confirmLabel="Từ chối"
        danger
        requireReason
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={(reason) =>
          void decide(
            () => api.rejectAdminPhoneChange(userId, { reason }),
            "Đã từ chối đề nghị đổi số điện thoại.",
            "Không từ chối được.",
          )
        }
      />
    </section>
  );
}
