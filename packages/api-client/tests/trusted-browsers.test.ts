import assert from "node:assert/strict";
import test from "node:test";
import { createApiClient, createMockServer } from "../src";

async function otpLogin(
  api: ReturnType<typeof createApiClient>,
  username: string,
  rememberBrowser?: boolean,
) {
  const step1 = await api.staffLogin("admin", username, "pw123456");
  assert.ok("otp_required" in step1);
  assert.ok(step1.dev_otp);
  const step2 = await api.staffLogin(
    "admin",
    username,
    "pw123456",
    step1.dev_otp,
    step1.challenge_id,
    "Chrome trên Linux",
    rememberBrowser,
  );
  assert.ok(!("otp_required" in step2));
  return step2;
}

test("Trusted browsers (mock): default không nhớ; chọn nhớ bỏ qua OTP; đăng xuất không mất", async () => {
  const server = createMockServer();
  const api = createApiClient({ baseUrl: "http://mock", mode: "mock", client: "admin", mockServer: server });

  // Không chọn ô -> lần sau vẫn hỏi OTP
  await otpLogin(api, "admin1", false);
  await api.logout("admin");
  const askAgain = await api.staffLogin("admin", "admin1", "pw123456");
  assert.ok("otp_required" in askAgain);

  // Chọn ô -> lần sau bỏ qua OTP kể cả sau đăng xuất thường
  const tok = await otpLogin(api, "admin1", true);
  assert.equal("trusted_token" in tok, false);
  assert.deepEqual(await api.getTrustedBrowsersCount(), { count: 1 });
  await api.logout("admin");

  const skip = await api.staffLogin("admin", "admin1", "pw123456");
  assert.ok(!("otp_required" in skip));
});

test("Trusted browsers (mock): sai mật khẩu không lộ trạng thái ghi nhớ", async () => {
  const s1 = createMockServer();
  const a1 = createApiClient({ baseUrl: "http://mock", mode: "mock", client: "admin", mockServer: s1 });
  await otpLogin(a1, "admin1", true);
  await a1.logout("admin");

  const s2 = createMockServer();
  const a2 = createApiClient({ baseUrl: "http://mock", mode: "mock", client: "admin", mockServer: s2 });

  let err1: unknown;
  let err2: unknown;
  try {
    await a1.staffLogin("admin", "admin1", "");
  } catch (e) {
    err1 = e;
  }
  try {
    await a2.staffLogin("admin", "admin1", "");
  } catch (e) {
    err2 = e;
  }
  assert.deepEqual((err1 as { problem: unknown }).problem, (err2 as { problem: unknown }).problem);
});

test("Trusted browsers (mock): nhiều tài khoản chung trình duyệt không áp chéo, không đè nhau", async () => {
  const server = createMockServer();
  const api = createApiClient({ baseUrl: "http://mock", mode: "mock", client: "admin", mockServer: server });

  await otpLogin(api, "admin1", true);
  await api.logout("admin");

  // Tài khoản khác vẫn bị hỏi OTP
  const askOther = await api.staffLogin("admin", "ql.khaithac", "pw123456");
  assert.ok("otp_required" in askOther);

  await otpLogin(api, "ql.khaithac", true);
  await api.logout("admin");

  // Cả hai đều bỏ qua OTP
  const r1 = await api.staffLogin("admin", "admin1", "pw123456");
  assert.ok(!("otp_required" in r1));
  await api.logout("admin");
  const r2 = await api.staffLogin("admin", "ql.khaithac", "pw123456");
  assert.ok(!("otp_required" in r2));

  // Quên mọi trình duyệt của ql.khaithac không ảnh hưởng admin1
  assert.deepEqual(await api.forgetTrustedBrowsers(), { status: "ok", revoked_count: 1 });
  assert.deepEqual(await api.getTrustedBrowsersCount(), { count: 0 });
  await api.logout("admin");

  assert.ok("otp_required" in (await api.staffLogin("admin", "ql.khaithac", "pw123456")));
  assert.ok(!("otp_required" in (await api.staffLogin("admin", "admin1", "pw123456"))));
});

test("Trusted browsers (mock): thu hồi khi đổi mật khẩu, đặt lại mật khẩu, khóa, đổi vai trò, đăng xuất từ xa", async () => {
  const server = createMockServer();
  const admin = createApiClient({ baseUrl: "http://mock", mode: "mock", client: "admin", mockServer: server });
  const target = createApiClient({ baseUrl: "http://mock", mode: "mock", client: "admin", mockServer: server });

  await otpLogin(admin, "admin1", false);

  // Đổi mật khẩu
  await otpLogin(target, "ql.khaithac", true);
  await target.changePassword("admin", { old_password: "pw123456", new_password: "NewPass@123" });
  assert.ok("otp_required" in (await target.staffLogin("admin", "ql.khaithac", "NewPass@123")));

  // Đặt lại mật khẩu
  await otpLogin(target, "ql.khaithac", true);
  const pr = await target.requestPasswordReset("0900000005");
  await target.confirmPasswordReset("0900000005", pr.challenge_id, pr.dev_otp!, "ResetPass@123");
  assert.ok("otp_required" in (await target.staffLogin("admin", "ql.khaithac", "ResetPass@123")));

  // Đổi vai trò / phạm vi
  await otpLogin(target, "ql.khaithac", true);
  await admin.updateAdminUser("user-center-ops", { roles: [{ role: "MANAGER", scope: "CENTER_CARE" }] });
  assert.ok("otp_required" in (await target.staffLogin("admin", "ql.khaithac", "ResetPass@123")));

  // Khóa -> mở lại vẫn hỏi OTP
  await otpLogin(target, "ql.khaithac", true);
  await admin.lockAdminUser("user-center-ops", { reason: "Kiểm tra" });
  await admin.unlockAdminUser("user-center-ops", { reason: "Xong" });
  assert.ok("otp_required" in (await target.staffLogin("admin", "ql.khaithac", "ResetPass@123")));

  // Đăng xuất từ xa
  const sess = await otpLogin(target, "ql.khaithac", true);
  await admin.revokeAdminSession(sess.session.session_id, { reason: "Thu hồi" });
  assert.ok("otp_required" in (await target.staffLogin("admin", "ql.khaithac", "ResetPass@123")));
});
