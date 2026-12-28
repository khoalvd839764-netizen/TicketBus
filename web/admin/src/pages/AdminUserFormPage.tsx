import React, { useCallback, useEffect, useState } from "react";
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

type Dialog =
  | "createConfirm"
  | "saveConfirm"
  | "lock"
  | "unlock"
  | "confirm"
  | "reject"
  | "phone"
  | "phoneApplyConfirm"
  | "selfPhone"
  | "phoneConfirm"
  | "phoneReject"
  | "removeCenterOps"
  | "removeCenterCare"
  | null;

function UserForm({
  companies,
  user,
  reload,
  onNavigate,
}: Data & { reload: () => Promise<void>; onNavigate: (path: string) => void }) {
  const { api, adminMe, endLocalSession } = useAuth();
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
  const [selfOtpChallengeId, setSelfOtpChallengeId] = useState<string | null>(null);
  const [selfOtpCode, setSelfOtpCode] = useState("");
  const [selfDevOtp, setSelfDevOtp] = useState<string | null>(null);
  const [selfPhoneErr, setSelfPhoneErr] = useState<string | null>(null);

  const role = managerRole(choice);
  const companyName = companies.find((c) => c.id === companyId)?.name ?? null;
  const isSelf = user?.id === adminMe?.session.user_id;
  const roleChanged = Boolean(user && choiceFromRoles(user.roles) !== choice);
  const hasCenterOps = Boolean(user?.roles.some((r) => r.role === "MANAGER" && r.scope === "CENTER_OPS"));
  const hasCenterCare = Boolean(user?.roles.some((r) => r.role === "MANAGER" && r.scope === "CENTER_CARE"));
  const hasBothCenterScopes = hasCenterOps && hasCenterCare;

  useEffect(() => {
    if (user) {
      setChoice(choiceFromRoles(user.roles));
      setFullName(user.full_name ?? "");
      setCompanyId(user.company_id ?? "");
    }
  }, [user]);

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

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!fullName.trim()) return;
    if (!user && !phone.trim()) return;
    setDialog(user ? "saveConfirm" : "createConfirm");
  }

  async function submitCreate() {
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
        setDialog(null);
        onNavigate(`/admin/users/${created.id}`);
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không tạo được tài khoản.") });
        setDialog(null);
      }
    });
  }

  function resetSelfPhoneModal() {
    setDialog(null);
    setSelfOtpChallengeId(null);
    setSelfOtpCode("");
    setSelfDevOtp(null);
    setSelfPhoneErr(null);
  }

  async function handleRequestSelfOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!newPhone.trim()) return;
    setSelfPhoneErr(null);
    await run(async () => {
      try {
        const ch = await api.requestSelfAdminPhoneChangeOtp({ new_phone: newPhone.trim() });
        setSelfOtpChallengeId(ch.challenge_id);
        setSelfDevOtp(ch.dev_otp ?? null);
        setSelfOtpCode("");
      } catch (err) {
        setSelfPhoneErr(errorText(err, "Không gửi được mã xác nhận tới số mới."));
      }
    });
  }

  async function handleConfirmSelfPhone(e: React.FormEvent) {
    e.preventDefault();
    if (!selfOtpChallengeId || !selfOtpCode.trim()) return;
    setSelfPhoneErr(null);
    await run(async () => {
      try {
        await api.confirmSelfAdminPhoneChange({
          new_phone: newPhone.trim(),
          challenge_id: selfOtpChallengeId,
          code: selfOtpCode.trim(),
          reason: phoneReason.trim() || "Admin tự đổi số điện thoại",
        });
        resetSelfPhoneModal();
        endLocalSession();
        onNavigate("/login");
      } catch (err) {
        setSelfPhoneErr(errorText(err, "Không đổi được số điện thoại."));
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

            {user && user.status === "ACTIVE" && hasBothCenterScopes && !isSelf ? (
              <div className="tb-action-group" aria-label="Gỡ riêng một phạm vi Trung tâm">
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setDialog("removeCenterOps")}
                >
                  Gỡ phạm vi Khai thác
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setDialog("removeCenterCare")}
                >
                  Gỡ phạm vi Vé và khách hàng
                </Button>
              </div>
            ) : null}
          </div>

          <RolePermissionPanel
            heading={user ? "Quyền đang có" : "Quyền sẽ có"}
            sections={managerPermissions(choice, companyName)}
          />
        </div>

        <div className="tb-bottom">
          <AlertBanner tone="warn">
            {user?.status === "PENDING"
              ? "Tài khoản cũ đang chờ xác nhận, chưa đăng nhập được. Admin bất kỳ có thể xác nhận hoặc từ chối."
              : user
                ? "Đổi vai trò, phạm vi hoặc số điện thoại có hiệu lực ngay, không cần xác nhận thêm và sẽ thu hồi mọi phiên đang mở của tài khoản đó. Không ai tự khóa hay tự đổi vai trò của mình."
                : "Tài khoản có hiệu lực ngay, không cần xác nhận thêm. Link đặt mật khẩu gửi thẳng tới số điện thoại này; bạn không thấy mật khẩu."}
          </AlertBanner>
          {user?.pending_phone ? (
            <AlertBanner tone="warn">
              {`${user.pending_phone_requested_by_name ?? "Admin"} đã đề nghị đổi số thành ${ensureMaskedPhone(user.pending_phone)} (dữ liệu cũ). Admin bất kỳ có thể xác nhận hoặc từ chối ngay.`}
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
                {user.status !== "PENDING" && !isSelf ? (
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
                    Đổi số điện thoại
                  </Button>
                ) : null}
                {user.status === "ACTIVE" && isSelf ? (
                  <Button
                    size="lg"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setNewPhone("");
                      setPhoneReason("");
                      setSelfOtpChallengeId(null);
                      setSelfOtpCode("");
                      setSelfDevOtp(null);
                      setSelfPhoneErr(null);
                      setDialog("selfPhone");
                    }}
                  >
                    Đổi số điện thoại của tôi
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
                  <>
                    <Button
                      size="lg"
                      disabled={busy}
                      onClick={() => setDialog("confirm")}
                    >
                      Xác nhận tài khoản
                    </Button>
                    <Button
                      size="lg"
                      variant="danger"
                      disabled={busy}
                      onClick={() => setDialog("reject")}
                    >
                      Từ chối
                    </Button>
                  </>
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
                    : "Tạo tài khoản"}
              </Button>
            </div>
          </div>
        </div>
      </form>

      <ConfirmModal
        open={dialog === "createConfirm"}
        title="Tạo tài khoản có hiệu lực ngay?"
        description={`Tạo tài khoản ${fullName.trim()} với vai trò ${role.title}${role.needsCompany && companyName ? ` (${companyName})` : ""}. Tài khoản hoạt động ngay, không cần xác nhận thêm.`}
        confirmLabel="Tạo tài khoản"
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={() => void submitCreate()}
      />

      {user ? (
        <>
          <ConfirmModal
            open={dialog === "saveConfirm"}
            title={roleChanged ? "Lưu thay đổi vai trò ngay?" : "Lưu thay đổi tài khoản?"}
            description={
              roleChanged
                ? `Thay đổi sang vai trò ${role.title} có hiệu lực ngay, không cần xác nhận thêm. Mọi phiên đăng nhập và trình duyệt đã nhớ của tài khoản này sẽ bị thu hồi.`
                : `Cập nhật thông tin tài khoản ${fullName.trim()}.`
            }
            confirmLabel="Lưu thay đổi"
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={() =>
              void act(
                () => api.updateAdminUser(user.id, { full_name: fullName.trim(), roles: role.grants }),
                roleChanged
                  ? "Đã lưu thay đổi vai trò. Thay đổi có hiệu lực ngay."
                  : "Đã lưu thay đổi tài khoản.",
                "Không lưu được tài khoản.",
              )
            }
          />
          <ConfirmModal
            open={dialog === "phoneConfirm"}
            title="Xác nhận số điện thoại mới?"
            description={`Đổi sang ${ensureMaskedPhone(user.pending_phone)} có hiệu lực ngay. Mã đăng nhập sẽ gửi tới số mới, mọi phiên đang mở và trình duyệt đã nhớ bị thu hồi.`}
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
              title="Đổi số điện thoại"
              description="Có hiệu lực ngay, không cần xác nhận thêm. Mọi phiên và trình duyệt đã nhớ của tài khoản này sẽ bị thu hồi."
              busy={busy}
              onClose={() => setDialog(null)}
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newPhone.trim() || !phoneReason.trim()) return;
                  setDialog("phoneApplyConfirm");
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
                    Tiếp tục
                  </Button>
                </div>
              </form>
            </Modal>
          ) : null}
          <ConfirmModal
            open={dialog === "phoneApplyConfirm"}
            title="Xác nhận đổi số ngay?"
            description={`Đổi số điện thoại sang ${newPhone.trim()} ngay lập tức. Mọi phiên đăng nhập và trình duyệt đã nhớ của tài khoản này sẽ bị thu hồi.`}
            confirmLabel="Đổi số ngay"
            danger
            busy={busy}
            onCancel={() => setDialog("phone")}
            onConfirm={() =>
              void act(
                () =>
                  api.requestAdminPhoneChange(user.id, {
                    new_phone: newPhone.trim(),
                    reason: phoneReason.trim(),
                  }),
                "Đã đổi số điện thoại. Thay đổi có hiệu lực ngay; mọi phiên và trình duyệt đã nhớ đã bị thu hồi.",
                "Không đổi được số điện thoại.",
              )
            }
          />
          {dialog === "selfPhone" ? (
            <Modal
              title="Đổi số điện thoại của tôi"
              description="Cần xác minh mã OTP gửi tới số điện thoại MỚI để tránh gõ nhầm. Sau khi đổi, mọi phiên và trình duyệt đã nhớ bị thu hồi và bạn phải đăng nhập lại."
              busy={busy}
              onClose={resetSelfPhoneModal}
            >
              {!selfOtpChallengeId ? (
                <form onSubmit={(e) => void handleRequestSelfOtp(e)}>
                  <FormField id="self-new-phone" label="Số điện thoại mới">
                    <input
                      id="self-new-phone"
                      type="tel"
                      className="tb-input"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      required
                    />
                  </FormField>
                  <FormField id="self-phone-reason" label="Lý do (tùy chọn)">
                    <input
                      id="self-phone-reason"
                      className="tb-input"
                      value={phoneReason}
                      onChange={(e) => setPhoneReason(e.target.value)}
                    />
                  </FormField>
                  {selfPhoneErr ? <AlertBanner tone="error">{selfPhoneErr}</AlertBanner> : null}
                  <div className="tb-modal-actions">
                    <Button variant="secondary" disabled={busy} onClick={resetSelfPhoneModal}>
                      Hủy
                    </Button>
                    <Button type="submit" disabled={busy}>
                      {busy ? "Đang gửi..." : "Gửi mã OTP tới số mới"}
                    </Button>
                  </div>
                </form>
              ) : (
                <form onSubmit={(e) => void handleConfirmSelfPhone(e)}>
                  <AlertBanner tone="info">
                    {`Mã xác nhận đã được gửi tới số ${newPhone.trim()}.`}
                    {selfDevOtp ? ` Mã thử nghiệm (dev): ${selfDevOtp}` : ""}
                  </AlertBanner>
                  <FormField id="self-otp-code" label="Mã OTP">
                    <input
                      id="self-otp-code"
                      className="tb-input"
                      inputMode="numeric"
                      value={selfOtpCode}
                      onChange={(e) => setSelfOtpCode(e.target.value)}
                      required
                    />
                  </FormField>
                  {selfPhoneErr ? <AlertBanner tone="error">{selfPhoneErr}</AlertBanner> : null}
                  <div className="tb-modal-actions">
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => {
                        setSelfOtpChallengeId(null);
                        setSelfDevOtp(null);
                        setSelfOtpCode("");
                        setSelfPhoneErr(null);
                      }}
                    >
                      Đổi số khác
                    </Button>
                    <Button type="submit" disabled={busy}>
                      {busy ? "Đang xác nhận..." : "Xác nhận đổi số"}
                    </Button>
                  </div>
                </form>
              )}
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
            open={dialog === "removeCenterOps"}
            title="Gỡ phạm vi Trung tâm, Khai thác?"
            description="Tài khoản chỉ còn phạm vi Vé và khách hàng. Thay đổi có hiệu lực ngay."
            confirmLabel="Gỡ Khai thác"
            danger
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={() =>
              void act(
                () =>
                  api.updateAdminUser(user.id, {
                    full_name: fullName.trim(),
                    roles: [{ role: "MANAGER", scope: "CENTER_CARE" }],
                  }),
                "Đã gỡ phạm vi Khai thác. Thay đổi có hiệu lực ngay.",
                "Không gỡ được phạm vi Khai thác.",
              )
            }
          />
          <ConfirmModal
            open={dialog === "removeCenterCare"}
            title="Gỡ phạm vi Trung tâm, Vé và khách hàng?"
            description="Tài khoản chỉ còn phạm vi Khai thác. Thay đổi có hiệu lực ngay."
            confirmLabel="Gỡ Vé và khách hàng"
            danger
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={() =>
              void act(
                () =>
                  api.updateAdminUser(user.id, {
                    full_name: fullName.trim(),
                    roles: [{ role: "MANAGER", scope: "CENTER_OPS" }],
                  }),
                "Đã gỡ phạm vi Vé và khách hàng. Thay đổi có hiệu lực ngay.",
                "Không gỡ được phạm vi Vé và khách hàng.",
              )
            }
          />
          <ConfirmModal
            open={dialog === "confirm"}
            title="Xác nhận tài khoản?"
            description="Kích hoạt để tài khoản này đặt mật khẩu và đăng nhập được ngay."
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
          <ConfirmModal
            open={dialog === "reject"}
            title="Từ chối tài khoản đang chờ?"
            description="Tài khoản sẽ chuyển sang trạng thái Đã khóa và không đăng nhập được. Ghi rõ lý do để lưu nhật ký."
            confirmLabel="Từ chối"
            danger
            requireReason
            busy={busy}
            onCancel={() => setDialog(null)}
            onConfirm={(reason) =>
              void act(
                () => api.rejectAdminUser(user.id, { reason }),
                "Đã từ chối tài khoản.",
                "Không từ chối được tài khoản.",
              )
            }
          />
        </>
      ) : null}
    </section>
  );
}
