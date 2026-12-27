import React, { useCallback, useState } from "react";
import type { OffboardCheck } from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  ConfirmModal,
  FormField,
  Icon,
  LoadError,
  PageHeader,
  RolePermissionPanel,
  StateView,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { formatRoleGrants } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { setFlash } from "../features/flash";
import { useResource } from "../features/list/useResource";

const CONDITIONS: Record<
  OffboardCheck["conditions"][number]["code"],
  [ok: string, blocked: string]
> = {
  NO_OPEN_SHIFT: ["Không còn ca đang mở", "Còn ca đang mở"],
  SHIFTS_SETTLED: ["Mọi ca đã đối soát xong", "Còn ca chưa đối soát xong, chờ Quản lý đơn vị"],
  SIGNED_OUT_OF_DEVICES: [
    "Đã đăng xuất khỏi POS và máy quầy",
    "Còn đăng nhập trên POS hoặc máy quầy",
  ],
};

export function StaffOffboardPage({
  userId,
  onNavigate,
}: {
  userId: string;
  onNavigate: (path: string) => void;
}) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const res = useResource(
    useCallback(async () => {
      const [user, check] = await Promise.all([
        api.getAdminUser(userId),
        api.getAdminOffboardCheck(userId),
      ]);
      return { user, check };
    }, [api, userId]),
  );
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [lockOpen, setLockOpen] = useState(false);

  if (!res.data) {
    return res.error ? (
      <LoadError error={res.error} onRetry={() => void res.reload()} />
    ) : (
      <StateView kind="loading" />
    );
  }
  const { user, check } = res.data;

  async function handleOffboard(e: React.FormEvent) {
    e.preventDefault();
    if (!check.can_offboard || !reason.trim()) return;
    setMsg(null);
    await run(async () => {
      try {
        await api.offboardAdminUser(userId, { reason: reason.trim() });
        setFlash("/it/staff", `Đã cho ${user.full_name || user.username} nghỉ việc.`);
        onNavigate("/it/staff");
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không cho nghỉ việc được.") });
        await res.reload();
      }
    });
  }

  async function lockFirst(lockReason: string) {
    await run(async () => {
      try {
        await api.lockAdminUser(userId, { reason: lockReason });
        setMsg({ tone: "ok", text: "Đã khóa tài khoản và đăng xuất các phiên." });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không khóa được tài khoản.") });
      }
      setLockOpen(false);
    });
  }

  return (
    <section className="tb-page" aria-labelledby="af10-title">
      <PageHeader
        id="af10-title"
        title={`Cho ${user.full_name || user.username} nghỉ việc?`}
        subtitle={[formatRoleGrants(user.roles), user.company_name].filter(Boolean).join(", ")}
      />

      <form onSubmit={handleOffboard}>
        <div className="tb-split">
          <div>
            <h2 className="tb-section-title">Điều kiện, phải đủ mới cho nghỉ được</h2>
            {check.conditions.map((cond) => (
              <div
                key={cond.code}
                className={`tb-check-card ${cond.ok ? "" : "tb-check-card--fail"}`}
              >
                <Icon name={cond.ok ? "check" : "warn"} size={18} />
                <span className="tb-sr-only">{cond.ok ? "Đạt:" : "Còn vướng:"}</span>
                <span>
                  {cond.ok ? CONDITIONS[cond.code][0] : cond.detail || CONDITIONS[cond.code][1]}
                </span>
              </div>
            ))}
            <FormField id="offboard-reason" label="Lý do, bắt buộc">
              <input
                id="offboard-reason"
                className="tb-input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
              />
            </FormField>
          </div>

          <RolePermissionPanel
            heading="Sau khi cho nghỉ"
            sections={[
              {
                items: [
                  { icon: "lock", text: "Gỡ vai trò nhân viên, đăng xuất mọi máy." },
                  { icon: "bell", text: "Ca sắp tới bị gỡ, Quản lý đơn vị xếp người." },
                  { icon: "users", text: "IT đơn vị mới thêm lại theo số điện thoại." },
                  { icon: "cal", text: "Ví và thẻ cá nhân giữ nguyên." },
                ],
              },
            ]}
          />
        </div>

        <div className="tb-bottom">
          {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}
          <div className="tb-action-bar">
            <div className="tb-action-group tb-action-group--end">
              <Button
                size="lg"
                variant="secondary"
                disabled={busy}
                onClick={() => onNavigate(`/it/staff/${userId}`)}
              >
                Hủy
              </Button>
              {user.status === "ACTIVE" ? (
                <Button
                  size="lg"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setLockOpen(true)}
                >
                  Khóa tài khoản trước
                </Button>
              ) : null}
              <Button
                type="submit"
                size="lg"
                variant="danger"
                disabled={!check.can_offboard || !reason.trim() || busy}
              >
                {busy ? "Đang xử lý..." : "Cho nghỉ việc"}
              </Button>
            </div>
          </div>
        </div>
      </form>

      <ConfirmModal
        open={lockOpen}
        title="Khóa tài khoản trước?"
        description="Khóa tài khoản sẽ đăng xuất mọi phiên của nhân viên, sau đó kiểm tra lại điều kiện cho nghỉ."
        confirmLabel="Khóa tài khoản"
        danger
        requireReason
        busy={busy}
        onCancel={() => setLockOpen(false)}
        onConfirm={(r) => void lockFirst(r)}
      />
    </section>
  );
}
