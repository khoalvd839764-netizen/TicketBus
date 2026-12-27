import React, { useCallback, useState } from "react";
import type { AdminUser } from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  LoadError,
  PageHeader,
  RolePermissionPanel,
  StateView,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { formatRoleGrants } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { ReasonFields, useReason } from "../features/devices/ReasonForm";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";

const LOCK_REASONS = [
  "Nghi tài khoản bị lộ",
  "Mất điện thoại hoặc mất máy",
  "Nghỉ việc đột xuất",
  "Lý do khác",
];

export function EmergencyLockUserPage({
  userId,
  onNavigate,
}: {
  userId: string;
  onNavigate: (path: string) => void;
}) {
  const { api } = useAuth();
  const res = useResource(useCallback(() => api.getAdminUser(userId), [api, userId]));
  if (res.data) return <Lock user={res.data} onNavigate={onNavigate} />;
  if (res.error) return <LoadError error={res.error} onRetry={() => void res.reload()} />;
  return <StateView kind="loading" />;
}

function Lock({ user, onNavigate }: { user: AdminUser; onNavigate: (path: string) => void }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const reason = useReason(LOCK_REASONS);
  const [msg, setMsg] = useState<string | null>(null);
  const back = `/company/staff/${user.id}`;

  async function handleLock(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.value) {
      return setMsg(
        reason.choice === "Lý do khác"
          ? "Chọn “Lý do khác” thì phải ghi rõ."
          : "Vui lòng chọn lý do khóa tài khoản.",
      );
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.lockAdminUser(user.id, { reason: reason.value! });
        onNavigate(back);
      } catch (err) {
        setMsg(errorText(err, "Không khóa được tài khoản."));
      }
    });
  }

  return (
    <section className="tb-page" aria-labelledby="ad6-title">
      <PageHeader
        id="ad6-title"
        title={`Khóa tài khoản của ${user.full_name || user.username}?`}
        subtitle={formatRoleGrants(user.roles)}
      />

      <form onSubmit={handleLock}>
        <div className="tb-split">
          <div>
            <ReasonFields reason={reason} />
          </div>
          <RolePermissionPanel
            heading="Sau khi khóa"
            sections={[
              {
                items: [
                  { icon: "lock", text: "Không đăng nhập được vào app và máy nào nữa." },
                  { icon: "bell", text: "IT đơn vị nhận thông báo để kiểm tra." },
                  { icon: "users", text: "Chỉ IT đơn vị mở khóa lại được." },
                  {
                    icon: "cal",
                    text: "Ca sắp tới không tự đổi. Vào Phân ca tuần để xếp người thay.",
                  },
                ],
              },
            ]}
          />
        </div>

        <div className="tb-bottom">
          {msg ? <AlertBanner tone="error">{msg}</AlertBanner> : null}
          <div className="tb-action-bar">
            <div className="tb-action-group tb-action-group--end">
              <Button size="lg" variant="secondary" onClick={() => onNavigate(back)}>
                Hủy
              </Button>
              <Button type="submit" size="lg" variant="danger" disabled={busy || !reason.value}>
                {busy ? "Đang khóa..." : "Khóa tài khoản ngay"}
              </Button>
            </div>
          </div>
        </div>
      </form>
    </section>
  );
}
