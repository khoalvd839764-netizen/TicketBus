import React, { useCallback, useState } from "react";
import type { AdminUser } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  CheckCard,
  ConfirmModal,
  FormField,
  LoadError,
  Modal,
  PageHeader,
  RolePermissionPanel,
  StateView,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { userStatusMeta } from "../features/auth/roles";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { ensureMaskedPhone, formatRecent } from "../features/format";
import { useResource } from "../features/list/useResource";
import { isValidVnPhone, phoneValidationError } from "../features/phone";
import { buildCreateRequest, describeStaffRoleChange, staffGrants } from "../features/staff/forms";
import { LoginHistory } from "../features/staff/LoginHistory";
import { staffPermissions } from "../features/staff/permissions";

export function StaffFormPage({
  userId,
  onNavigate,
}: {
  userId: string | null;
  onNavigate: (path: string) => void;
}) {
  return userId ? (
    <EditStaff userId={userId} onNavigate={onNavigate} />
  ) : (
    <StaffForm user={null} onNavigate={onNavigate} />
  );
}

function EditStaff({ userId, onNavigate }: { userId: string; onNavigate: (path: string) => void }) {
  const { api } = useAuth();
  const res = useResource(useCallback(() => api.getAdminUser(userId), [api, userId]));
  if (res.data) return <StaffForm user={res.data} reload={res.reload} onNavigate={onNavigate} />;
  if (res.error) return <LoadError error={res.error} onRetry={() => void res.reload()} />;
  return <StateView kind="loading" />;
}

type Dialog = "lock" | "unlock" | "phone" | "roles" | "reset" | "resendActivation" | null;

function StaffForm({
  user,
  reload,
  onNavigate,
}: {
  user: AdminUser | null;
  reload?: () => Promise<void>;
  onNavigate: (path: string) => void;
}) {
  const { api, adminMe } = useAuth();
  const { busy, run } = useAsyncAction();

  const [fullName, setFullName] = useState(user?.full_name ?? "");
  const [phone, setPhone] = useState("");
  const [crew, setCrew] = useState(user ? user.roles.some((r) => r.role === "CREW") : true);
  const [cashier, setCashier] = useState(
    user ? user.roles.some((r) => r.role === "CASHIER") : false,
  );
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [otherCompany, setOtherCompany] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [newPhone, setNewPhone] = useState("");
  const [phoneReason, setPhoneReason] = useState("");

  const companyName = user?.company_name ?? adminMe?.company?.name ?? "đơn vị của bạn";
  const phoneErr = !user ? phoneValidationError(phone) : null;
  const newPhoneErr = phoneValidationError(newPhone);
  const currentGrants = staffGrants(crew, cashier);
  const roleChange = user ? describeStaffRoleChange(user.roles, currentGrants) : null;

  async function act(call: () => Promise<unknown>, ok: string, fallback: string) {
    setMsg(null);
    await run(async () => {
      try {
        await call();
        setMsg({ tone: "ok", text: ok });
        await reload?.();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, fallback) });
      }
      setDialog(null);
    });
  }

  async function saveExistingStaff() {
    if (!user) return;
    const roles = staffGrants(crew, cashier);
    await act(
      () => api.updateAdminUser(user.id, { full_name: fullName.trim(), roles }),
      "Đã lưu thông tin nhân viên.",
      "Không lưu được nhân viên.",
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const roles = staffGrants(crew, cashier);
    if (!roles.length) {
      setMsg({ tone: "error", text: "Phải chọn ít nhất một vai trò." });
      return;
    }
    if (user) {
      if (roleChange?.changed) {
        setDialog("roles");
        return;
      }
      await saveExistingStaff();
      return;
    }
    if (!isValidVnPhone(phone)) {
      setMsg({ tone: "error", text: "Số điện thoại phải gồm 10 chữ số, bắt đầu bằng số 0." });
      return;
    }
    setMsg(null);
    setOtherCompany(false);
    await run(async () => {
      try {
        const created = await api.createAdminUser(buildCreateRequest({ fullName, phone, roles }));
        onNavigate(`/it/staff/${created.id}`);
      } catch (err) {
        if ((err as { problem?: { code?: string } })?.problem?.code === "PHONE_IN_OTHER_COMPANY")
          setOtherCompany(true);
        else setMsg({ tone: "error", text: errorText(err, "Không tạo được tài khoản.") });
      }
    });
  }

  function requestPhoneChange(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !newPhone.trim() || !phoneReason.trim() || !isValidVnPhone(newPhone)) return;
    const replacing = Boolean(user.pending_phone);
    void act(
      () =>
        api.requestAdminPhoneChange(user.id, {
          new_phone: newPhone.trim(),
          reason: phoneReason.trim(),
          replace_pending: replacing,
        }),
      replacing
        ? "Đã thay đề nghị đổi số điện thoại. Chờ Quản lý đơn vị xác nhận."
        : "Đã gửi đề nghị đổi số điện thoại. Chờ Quản lý đơn vị xác nhận.",
      "Không gửi được đề nghị đổi số.",
    );
  }

  return (
    <section className="tb-page" aria-labelledby="staff-form-title">
      <PageHeader
        id="staff-form-title"
        title={user ? user.full_name || user.username : "Thêm nhân viên"}
        subtitle={
          user
            ? `${ensureMaskedPhone(user.phone)}, ${companyName}`
            : `Tài khoản thuộc ${companyName}`
        }
      >
        <Button variant="secondary" onClick={() => onNavigate("/it/staff")}>
          Quay lại
        </Button>
      </PageHeader>

      <form onSubmit={handleSubmit}>
        <div className="tb-split">
          <div>
            <div className="tb-form-row">
              <FormField id="staff-name" label="Họ tên">
                <input
                  id="staff-name"
                  className="tb-input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </FormField>
              {!user ? (
                <FormField id="staff-phone" label="Số điện thoại" error={phoneErr}>
                  <input
                    id="staff-phone"
                    type="tel"
                    className="tb-input"
                    value={phone}
                    aria-invalid={otherCompany || Boolean(phoneErr)}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      setOtherCompany(false);
                    }}
                    required
                  />
                </FormField>
              ) : null}
            </div>

            <fieldset className="tb-fieldset">
              <legend className="tb-sr-only">Vai trò</legend>
              <div className="tb-heading-row">
                <span className="tb-section-title" aria-hidden="true">
                  Vai trò, chọn được cả hai
                </span>
                {user ? (
                  <Badge tone={userStatusMeta(user.status, true).tone}>
                    {userStatusMeta(user.status, true).label}
                  </Badge>
                ) : null}
              </div>
              <div className="tb-option-list">
                <CheckCard
                  title="Nhân viên xe"
                  desc="Tài xế, tiếp viên. Đăng nhập máy POS và App Nhân viên."
                  checked={crew}
                  onChange={setCrew}
                />
                <CheckCard
                  title="Thu ngân"
                  desc="Làm ở quầy bến xe. Đăng nhập máy quầy và App Nhân viên."
                  checked={cashier}
                  onChange={setCashier}
                />
              </div>
            </fieldset>

            {!user ? (
              <p className="tb-muted">
                Nhân viên dùng một tài khoản cho mọi app. Người kiêm hai vai trò thì mỗi ca chỉ dùng
                một vai trò.
              </p>
            ) : (
              <>
                <h2 className="tb-section-title">Đăng nhập gần nhất</h2>
                <dl className="tb-detail-list">
                  <div>
                    <dd>{formatRecent(user.last_login_at)}</dd>
                    <dt>{user.last_login_device ?? ""}</dt>
                  </div>
                  {user.pending_phone ? (
                    <div>
                      <dt>Chờ Quản lý đơn vị xác nhận số mới</dt>
                      <dd>{ensureMaskedPhone(user.pending_phone)}</dd>
                    </div>
                  ) : null}
                </dl>
              </>
            )}
          </div>

          <RolePermissionPanel
            heading={user ? "Quyền đang có" : "Quyền sẽ có"}
            sections={staffPermissions(crew, cashier)}
          />
        </div>

        <div className="tb-bottom">
          {otherCompany ? (
            <AlertBanner tone="error">
              Số này đang thuộc đơn vị khác. Đơn vị cũ phải cho nghỉ việc trước, rồi bạn mới thêm
              được.
            </AlertBanner>
          ) : !user ? (
            <AlertBanner tone="warn">
              Link đặt mật khẩu gửi thẳng tới số điện thoại này. Bạn không thấy mật khẩu.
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
                    disabled={busy}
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
                    Mở khóa
                  </Button>
                ) : null}
                <Button
                  size="lg"
                  variant="danger"
                  disabled={busy}
                  onClick={() => onNavigate(`/it/staff/${user.id}/offboard`)}
                >
                  Cho nghỉ việc
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setNewPhone("");
                    setPhoneReason("");
                    setDialog("phone");
                  }}
                >
                  Đề nghị đổi số
                </Button>
                {user.status === "PENDING" ? (
                  <Button
                    size="lg"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setDialog("resendActivation")}
                  >
                    Gửi lại kích hoạt
                  </Button>
                ) : user.status !== "DELETED" ? (
                  <Button
                    size="lg"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => setDialog("reset")}
                  >
                    Gửi link đặt lại mật khẩu
                  </Button>
                ) : null}
              </div>
            ) : null}
            <div className="tb-action-group tb-action-group--end">
              {!user ? (
                <Button size="lg" variant="secondary" onClick={() => onNavigate("/it/staff")}>
                  Hủy
                </Button>
              ) : null}
              <Button type="submit" size="lg" disabled={busy || otherCompany || Boolean(phoneErr)}>
                {busy ? "Đang lưu..." : user ? "Lưu thay đổi" : "Tạo tài khoản"}
              </Button>
            </div>
          </div>
        </div>
      </form>

      {user ? (
        <>
          <div className="tb-staff-history-section">
            <LoginHistory userId={user.id} />
          </div>
          <ConfirmModal
            open={dialog === "lock"}
            title="Khóa tài khoản nhân viên?"
            description="Nhân viên sẽ không đăng nhập được và mọi phiên đang mở bị thu hồi."
            confirmLabel="Khóa tài khoản"
            danger
            requireReason
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={(reason) =>
              void act(
                () => api.lockAdminUser(user.id, { reason }),
                "Đã khóa tài khoản nhân viên.",
                "Không khóa được tài khoản.",
              )
            }
          />
          <ConfirmModal
            open={dialog === "unlock"}
            title="Mở khóa tài khoản nhân viên?"
            description="Nhân viên sẽ đăng nhập lại được sau khi mở khóa."
            confirmLabel="Mở khóa"
            requireReason
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={(reason) =>
              void act(
                () => api.unlockAdminUser(user.id, { reason }),
                "Đã mở khóa tài khoản nhân viên.",
                "Không mở khóa được tài khoản.",
              )
            }
          />
          <ConfirmModal
            open={dialog === "resendActivation"}
            title="Gửi lại liên kết kích hoạt?"
            description={`Mã kích hoạt đặt mật khẩu sẽ gửi tới số ${ensureMaskedPhone(user.phone)}. Giới hạn gửi lại mỗi 60 giây.`}
            confirmLabel="Gửi lại kích hoạt"
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={() =>
              void act(
                () => api.resendStaffActivation(user.id),
                "Đã gửi lại kích hoạt tới số điện thoại nhân viên.",
                "Không gửi lại được kích hoạt.",
              )
            }
          />
          <ConfirmModal
            open={dialog === "reset"}
            title="Gửi link đặt lại mật khẩu?"
            description={`Link đặt lại mật khẩu sẽ gửi tới số ${ensureMaskedPhone(user.phone)}.`}
            confirmLabel="Gửi link"
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={() =>
              void act(
                () => api.sendAdminPasswordResetLink(user.id),
                "Đã gửi link đặt lại mật khẩu tới số điện thoại nhân viên.",
                "Không gửi được link.",
              )
            }
          />
          <ConfirmModal
            open={dialog === "roles"}
            title="Xác nhận thay đổi vai trò?"
            description={roleChange?.description ?? ""}
            confirmLabel="Lưu thay đổi"
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={() => void saveExistingStaff()}
          />
          {dialog === "phone" ? (
            <Modal
              title="Đề nghị đổi số điện thoại"
              description={
                user.pending_phone
                  ? `Đang có đề nghị đổi sang số ${ensureMaskedPhone(user.pending_phone)} chờ Quản lý đơn vị xác nhận. Gửi số mới sẽ thay thế đề nghị cũ.`
                  : "Quản lý đơn vị xác nhận thì số mới mới có hiệu lực."
              }
              busy={busy}
              onClose={() => setDialog(null)}
            >
              <form onSubmit={requestPhoneChange}>
                <FormField id="new-phone" label="Số điện thoại mới" error={newPhoneErr}>
                  <input
                    id="new-phone"
                    type="tel"
                    className="tb-input"
                    value={newPhone}
                    aria-invalid={Boolean(newPhoneErr)}
                    onChange={(e) => setNewPhone(e.target.value)}
                    required
                  />
                </FormField>
                <FormField id="phone-reason" label="Lý do">
                  <input
                    id="phone-reason"
                    className="tb-input"
                    value={phoneReason}
                    onChange={(e) => setPhoneReason(e.target.value)}
                    required
                  />
                </FormField>
                <div className="tb-modal-actions">
                  <Button variant="secondary" disabled={busy} onClick={() => setDialog(null)}>
                    Hủy
                  </Button>
                  <Button
                    type="submit"
                    disabled={busy || !newPhone.trim() || !phoneReason.trim() || Boolean(newPhoneErr)}
                  >
                    {busy
                      ? "Đang gửi..."
                      : user.pending_phone
                        ? "Thay đề nghị cũ"
                        : "Gửi Quản lý xác nhận"}
                  </Button>
                </div>
              </form>
            </Modal>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
