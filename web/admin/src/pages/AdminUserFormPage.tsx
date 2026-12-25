import React, { useCallback, useState } from "react";
import type { AdminCompany, AdminUser } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmModal,
  FormField,
  LoadError,
  Modal,
  PageHeader,
  RadioCards,
  RolePermissionPanel,
  StateView,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { userStatusMeta } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { ensureMaskedPhone, formatRecent, lowerFirst } from "../features/format";
import { useResource } from "../features/list/useResource";
import {
  buildCreateRequest,
  choiceFromRoles,
  MANAGER_ROLE_OPTIONS,
  managerRole,
  type ManagerChoice,
} from "../features/staff/forms";
import { managerPermissions } from "../features/staff/permissions";

interface Data {
  companies: AdminCompany[];
  user: AdminUser | null;
}

export function AdminUserFormPage({
  userId,
  onNavigate,
}: {
  userId: string | null;
  onNavigate: (path: string) => void;
}) {
  const { api } = useAuth();
  const res = useResource<Data>(
    useCallback(async () => {
      const [companies, user] = await Promise.all([
        api.listAdminCompanies(),
        userId ? api.getAdminUser(userId) : null,
      ]);
      return { companies: companies.items, user };
    }, [api, userId]),
  );

  if (res.data) return <UserForm {...res.data} reload={res.reload} onNavigate={onNavigate} />;
  if (res.error) return <LoadError error={res.error} onRetry={() => void res.reload()} />;
  return <StateView kind="loading" />;
}

type Dialog = "lock" | "unlock" | "confirm" | "phone" | "phoneConfirm" | "phoneReject" | null;

function UserForm({
  companies,
  user,
  reload,
  onNavigate,
}: Data & { reload: () => Promise<void>; onNavigate: (path: string) => void }) {
  const { api, adminMe } = useAuth();
  const { busy, run } = useAsyncAction();

  const [fullName, setFullName] = useState(user?.full_name ?? "");
  const [phone, setPhone] = useState("");
  const [choice, setChoice] = useState<ManagerChoice>(
    user ? choiceFromRoles(user.roles) : "MANAGER_COMPANY",
  );
  const [companyId, setCompanyId] = useState(user?.company_id ?? companies[0]?.id ?? "");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [newPhone, setNewPhone] = useState("");
  const [phoneReason, setPhoneReason] = useState("");

  const role = managerRole(choice);
  const companyName = companies.find((c) => c.id === companyId)?.name ?? null;
  const isSelf = user?.id === adminMe?.session.user_id;
  const isCreator = user?.created_by === adminMe?.session.user_id;

  async function act(call: () => Promise<unknown>, ok: string, fallback: string) {
    setMsg(null);
    await run(async () => {
      try {
        await call();
        setMsg({ tone: "ok", text: ok });
        await reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, fallback) });
      }
      setDialog(null);
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (user) {
      await act(
        () => api.updateAdminUser(user.id, { full_name: fullName.trim(), roles: role.grants }),
        "Đã lưu thay đổi tài khoản.",
        "Không lưu được tài khoản.",
      );
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        const created = await api.createAdminUser(
          buildCreateRequest({
            fullName,
            phone,
            roles: role.grants,
            companyId: role.needsCompany ? companyId : undefined,
          }),
        );
        onNavigate(`/admin/users/${created.id}`);
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không tạo được tài khoản.") });
      }
    });
  }

  const subtitle = user
    ? [
        role.title + (user.company_name ? ` ${user.company_name}` : ""),
        user.last_login_at
          ? `đăng nhập gần nhất ${lowerFirst(formatRecent(user.last_login_at))}`
          : "chưa đăng nhập lần nào",
      ].join(", ")
    : "Chỉ Admin tạo được";

  return (
    <section className="tb-page" aria-labelledby="aa5-title">
      <PageHeader
        id="aa5-title"
        title={user ? user.full_name || user.username : "Thêm tài khoản quản lý"}
        subtitle={subtitle}
      >
        {user && user.status !== "ACTIVE" ? (
          <Badge tone={userStatusMeta(user.status).tone}>{userStatusMeta(user.status).label}</Badge>
        ) : null}
      </PageHeader>

      <form onSubmit={handleSubmit}>
        <div className="tb-split">
          <div>
            <div className="tb-form-row">
              <FormField id="mgr-name" label="Họ tên">
                <input
                  id="mgr-name"
                  className="tb-input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </FormField>
              <FormField id="mgr-phone" label="Số điện thoại">
                <input
                  id="mgr-phone"
                  type="tel"
                  className="tb-input"
                  value={user ? ensureMaskedPhone(user.phone) : phone}
                  onChange={(e) => setPhone(e.target.value)}
                  readOnly={Boolean(user)}
                  required={!user}
                />
              </FormField>
            </div>

            <RadioCards
              name="role"
              legend="Vai trò"
              value={choice}
              onChange={setChoice}
              disabled={Boolean(user) && isSelf}
              options={MANAGER_ROLE_OPTIONS.map((o) => ({
                value: o.key,
                title: o.title,
                desc: o.desc,
              }))}
            />

            {role.needsCompany ? (
              <RadioCards
                name="company"
                variant="pill"
                legend="Phạm vi: chọn đơn vị vận tải"
                value={companyId}
                onChange={setCompanyId}
                disabled={Boolean(user)}
                options={companies.map((c) => ({ value: c.id, title: c.name }))}
              />
            ) : (
              <p className="tb-section-title">Phạm vi: toàn hệ thống</p>
            )}
          </div>

          <RolePermissionPanel
            heading={user ? "Quyền đang có" : "Quyền sẽ có"}
            sections={managerPermissions(choice, companyName)}
          />
        </div>

        <div className="tb-bottom">
          <AlertBanner tone="warn">
            {user?.status === "PENDING"
              ? isCreator
                ? "Bạn tạo tài khoản này nên một Admin khác phải xác nhận."
                : "Tài khoản đang chờ xác nhận, chưa đăng nhập được."
              : user
                ? "Đổi vai trò có hiệu lực ngay và được lưu vết. Không ai tự khóa hay tự đổi vai trò của mình."
                : role.needsSecondAdmin
                  ? "Admin khác phải xác nhận. Xác nhận xong, link đặt mật khẩu mới được gửi đi."
                  : "Link đặt mật khẩu gửi thẳng tới số điện thoại này. Bạn không thấy mật khẩu."}
          </AlertBanner>
          {user?.pending_phone ? (
            <AlertBanner tone="warn">
              {`${user.pending_phone_requested_by_name ?? "Admin"} đề nghị đổi số thành ${ensureMaskedPhone(user.pending_phone)}. Cần người thứ hai xác nhận: chủ tài khoản Admin hoặc một Admin không phải người đề nghị.`}
            </AlertBanner>
          ) : null}
          {msg ? <AlertBanner tone={msg.tone}>{msg.text}</AlertBanner> : null}

          <div className="tb-action-bar">
            {user ? (
              <div className="tb-action-group">
                {user.status === "ACTIVE" ? (
                  <Button
                    size="lg"
                    variant="danger"
                    disabled={isSelf || busy}
                    onClick={() => setDialog("lock")}
                  >
                    Khóa tài khoản
                  </Button>
                ) : null}
                {user.status === "LOCKED" ? (
                  <Button
                    size="lg"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setDialog("unlock")}
                  >
                    Mở khóa tài khoản
                  </Button>
                ) : null}
                {user.status !== "PENDING" && !isSelf && !user.pending_phone ? (
                  <Button size="lg" variant="secondary" disabled={busy} onClick={() => setDialog("phone")}>
                    Đề nghị đổi số
                  </Button>
                ) : null}
                {user.pending_phone ? (
                  <>
                    <Button size="lg" disabled={busy} onClick={() => setDialog("phoneConfirm")}>
                      Xác nhận số mới
                    </Button>
                    <Button size="lg" variant="secondary" disabled={busy} onClick={() => setDialog("phoneReject")}>
                      Từ chối số mới
                    </Button>
                  </>
                ) : null}
                {user.status === "PENDING" ? (
                  <Button
                    size="lg"
                    disabled={isCreator || busy}
                    onClick={() => setDialog("confirm")}
                  >
                    Xác nhận tài khoản
                  </Button>
                ) : (
                  <Button
                    size="lg"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void act(
                        () => api.sendAdminPasswordResetLink(user.id),
                        "Đã gửi link đặt lại mật khẩu tới số điện thoại đã đăng ký.",
                        "Không gửi được link.",
                      )
                    }
                  >
                    Gửi link đặt lại mật khẩu
                  </Button>
                )}
              </div>
            ) : null}
            <div className="tb-action-group tb-action-group--end">
              <Button size="lg" variant="secondary" onClick={() => onNavigate("/admin/users")}>
                Hủy
              </Button>
              <Button type="submit" size="lg" disabled={busy || (Boolean(user) && isSelf)}>
                {busy
                  ? "Đang lưu..."
                  : user
                    ? "Lưu thay đổi"
                    : role.needsSecondAdmin
                      ? "Gửi Admin khác xác nhận"
                      : "Tạo tài khoản"}
              </Button>
            </div>
          </div>
        </div>
      </form>

      {user ? (
        <>
          <ConfirmModal
            open={dialog === "phoneConfirm"}
            title="Xác nhận số điện thoại mới?"
            description={`Đổi sang ${ensureMaskedPhone(user.pending_phone)}. Mã đăng nhập sẽ gửi tới số mới và mọi phiên đang mở bị đăng xuất.`}
            confirmLabel="Xác nhận số mới"
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={() =>
              void act(
                () => api.confirmAdminPhoneChange(user.id),
                "Đã đổi số điện thoại.",
                "Không xác nhận được số mới.",
              )
            }
          />
          <ConfirmModal
            open={dialog === "phoneReject"}
            title="Từ chối đổi số?"
            description="Ghi rõ lý do để lưu nhật ký."
            confirmLabel="Từ chối"
            danger
            requireReason
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={(reason) =>
              void act(
                () => api.rejectAdminPhoneChange(user.id, { reason }),
                "Đã từ chối đề nghị đổi số.",
                "Không từ chối được.",
              )
            }
          />
          {dialog === "phone" ? (
            <Modal
              title="Đề nghị đổi số điện thoại"
              description="Người thứ hai xác nhận thì số mới mới có hiệu lực."
              busy={busy}
              onClose={() => setDialog(null)}
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newPhone.trim() || !phoneReason.trim()) return;
                  void act(
                    () =>
                      api.requestAdminPhoneChange(user.id, {
                        new_phone: newPhone.trim(),
                        reason: phoneReason.trim(),
                      }),
                    "Đã gửi đề nghị. Chờ một Admin khác xác nhận.",
                    "Không gửi được đề nghị đổi số.",
                  );
                }}
              >
                <FormField id="mgr-new-phone" label="Số điện thoại mới">
                  <input id="mgr-new-phone" type="tel" className="tb-input" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} required />
                </FormField>
                <FormField id="mgr-phone-reason" label="Lý do">
                  <input id="mgr-phone-reason" className="tb-input" value={phoneReason} onChange={(e) => setPhoneReason(e.target.value)} required />
                </FormField>
                <div className="tb-modal-actions">
                  <Button variant="secondary" disabled={busy} onClick={() => setDialog(null)}>
                    Hủy
                  </Button>
                  <Button type="submit" disabled={busy}>
                    Gửi Admin khác xác nhận
                  </Button>
                </div>
              </form>
            </Modal>
          ) : null}
          <ConfirmModal
            open={dialog === "lock"}
            title="Khóa tài khoản?"
            description="Tài khoản sẽ bị đăng xuất khỏi mọi thiết bị ngay."
            confirmLabel="Khóa tài khoản"
            danger
            requireReason
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={(reason) =>
              void act(
                () => api.lockAdminUser(user.id, { reason }),
                "Đã khóa tài khoản và đăng xuất mọi phiên đang mở.",
                "Không khóa được tài khoản.",
              )
            }
          />
          <ConfirmModal
            open={dialog === "unlock"}
            title="Mở khóa tài khoản?"
            description="Tài khoản sẽ đăng nhập lại được sau khi mở khóa."
            confirmLabel="Mở khóa"
            requireReason
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={(reason) =>
              void act(
                () => api.unlockAdminUser(user.id, { reason }),
                "Đã mở khóa tài khoản.",
                "Không mở khóa được tài khoản.",
              )
            }
          />
          <ConfirmModal
            open={dialog === "confirm"}
            title="Xác nhận tài khoản?"
            description="Xác nhận để tài khoản này đặt mật khẩu và đăng nhập được."
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={() =>
              void act(
                () => api.confirmAdminUser(user.id),
                "Đã xác nhận tài khoản.",
                "Không xác nhận được tài khoản.",
              )
            }
          />
        </>
      ) : null}
    </section>
  );
}
