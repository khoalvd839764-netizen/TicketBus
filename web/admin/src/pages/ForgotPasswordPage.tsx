import React, { useState } from "react";
import { AlertBanner, Button, FormField } from "../components";
import { AuthShell } from "../features/auth/AuthShell";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";

export function ForgotPasswordPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();

  const [phone, setPhone] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function requestReset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    await run(async () => {
      try {
        const res = await api.requestPasswordReset(phone.trim());
        setChallengeId(res.challenge_id);
        setDevOtp(res.dev_otp ?? null);
      } catch (err) {
        setError(errorText(err, "Không gửi được mã đặt lại mật khẩu."));
      }
    });
  }

  async function confirmReset(e: React.FormEvent) {
    e.preventDefault();
    if (!challengeId) return;
    if (password.length < 8) return setError("Mật khẩu mới cần tối thiểu 8 ký tự.");
    if (password !== again) return setError("Hai lần nhập mật khẩu mới không khớp.");
    setError(null);
    await run(async () => {
      try {
        await api.confirmPasswordReset(phone.trim(), challengeId, code.trim(), password);
        setDone(true);
      } catch (err) {
        setError(errorText(err, "Không đặt lại được mật khẩu."));
      }
    });
  }

  if (done) {
    return (
      <AuthShell>
        <h1 className="tb-auth-title">Đã lưu mật khẩu mới</h1>
        <p className="tb-auth-subtitle">Mọi phiên đăng nhập cũ đã được đăng xuất.</p>
        <AlertBanner tone="ok">Bạn có thể dùng mật khẩu mới để đăng nhập ngay.</AlertBanner>
        <Button size="lg" fullWidth autoFocus onClick={() => onNavigate("/login")}>
          Quay lại đăng nhập
        </Button>
      </AuthShell>
    );
  }

  // AG8
  if (challengeId) {
    return (
      <AuthShell>
        <h1 className="tb-auth-title">Đặt mật khẩu mới</h1>
        <p className="tb-auth-subtitle">Cho số điện thoại {phone}</p>
        <form onSubmit={confirmReset}>
          <FormField
            id="reset-otp"
            label="Mã xác nhận"
            hint={devOtp ? `Mã môi trường dev: ${devOtp}` : null}
          >
            <input
              id="reset-otp"
              className="tb-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
          </FormField>
          <FormField id="reset-password" label="Mật khẩu mới">
            <input
              id="reset-password"
              type="password"
              className="tb-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              required
            />
          </FormField>
          <FormField id="reset-password-again" label="Nhập lại mật khẩu mới">
            <input
              id="reset-password-again"
              type="password"
              className="tb-input"
              value={again}
              onChange={(e) => setAgain(e.target.value)}
              autoComplete="new-password"
              required
            />
          </FormField>
          <AlertBanner tone="warn">
            Đổi xong, các máy đang đăng nhập tài khoản này sẽ bị đăng xuất.
          </AlertBanner>
          {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
          <div className="tb-stack">
            <Button type="submit" size="lg" fullWidth disabled={busy}>
              {busy ? "Đang lưu..." : "Lưu mật khẩu mới"}
            </Button>
            <Button variant="link" onClick={() => setChallengeId(null)}>
              Quay lại
            </Button>
          </div>
        </form>
      </AuthShell>
    );
  }

  // AG7
  return (
    <AuthShell>
      <h1 className="tb-auth-title">Quên mật khẩu</h1>
      <p className="tb-auth-subtitle">Nhập số điện thoại đã đăng ký</p>
      <form onSubmit={requestReset}>
        <FormField id="forgot-phone" label="Số điện thoại">
          <input
            id="forgot-phone"
            type="tel"
            className="tb-input"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
          />
        </FormField>
        {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
        <div className="tb-stack">
          <Button type="submit" size="lg" fullWidth disabled={busy}>
            {busy ? "Đang gửi..." : "Gửi link đặt mật khẩu"}
          </Button>
          <Button variant="secondary" size="lg" fullWidth onClick={() => onNavigate("/login")}>
            Quay lại đăng nhập
          </Button>
        </div>
        <p className="tb-auth-note">Đã đổi số? Quản lý, IT hỏi Admin. Admin hỏi một Admin khác.</p>
      </form>
    </AuthShell>
  );
}
