import React, { useEffect, useRef, useState } from "react";
import { AlertBanner, Button, Icon } from "../components";
import { AppDownloads } from "../features/auth/AppDownloads";
import { AuthShell, type AuthDimLevel } from "../features/auth/AuthShell";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatCountdown } from "../features/format";

const RESEND_AFTER_S = 60;
const EMPTY_OTP = ["", "", "", "", "", ""];

type FocusedField = "username" | "password" | "otp" | null;

export function LoginPage({
  onNavigate,
  onAuthenticated,
}: {
  onNavigate: (path: string) => void;
  onAuthenticated: () => void;
}) {
  const { loginStep, sessionExpired, lastUsername, lastSessionHint, clearSessionExpired } =
    useAuth();
  const { busy, run } = useAsyncAction();

  const [username, setUsername] = useState(lastUsername);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<FocusedField>(null);
  const [typingPulse, setTypingPulse] = useState(false);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [digits, setDigits] = useState(EMPTY_OTP);
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [rememberBrowser, setRememberBrowser] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [lockedAccount, setLockedAccount] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  useEffect(() => {
    if (challengeId) otpRefs.current[0]?.focus();
  }, [challengeId]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, []);

  function triggerTypingPulse() {
    setTypingPulse(true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => setTypingPulse(false), 450);
  }

  const dimLevel: AuthDimLevel =
    lockedAccount || challengeId
      ? "none"
      : focusedField === "password"
        ? "deep"
        : focusedField === "username"
          ? "soft"
          : "none";
  const userFocused = !lockedAccount && !challengeId && focusedField === "username";
  const passFocused = !lockedAccount && !challengeId && focusedField === "password";
  const shellActive = focusedField !== null || busy || Boolean(username.trim() && password);
  const isCredentialsReady = !busy && Boolean(username.trim() && password);
  const isOtpReady = !busy && digits.every(Boolean);

  function fail(err: unknown, fallback: string) {
    if ((err as { problem?: { code?: string } })?.problem?.code === "ACCOUNT_NOT_ACTIVE") {
      setLockedAccount(username.trim());
      return;
    }
    setError(errorText(err, fallback));
  }

  async function sendCredentials() {
    setError(null);
    await run(async () => {
      try {
        const res = await loginStep(username.trim(), password);
        if ("otp_required" in res) {
          setChallengeId(res.challenge_id);
          setDevOtp(res.dev_otp ?? null);
          setRememberBrowser(false);
          setCountdown(Math.min(RESEND_AFTER_S, res.expires_in || RESEND_AFTER_S));
          setDigits(EMPTY_OTP);
          setFocusedField(null);
        } else {
          onAuthenticated();
        }
      } catch (err) {
        fail(err, "Không đăng nhập được. Vui lòng thử lại.");
      }
    });
  }

  function submitCredentials(e: React.FormEvent) {
    e.preventDefault();
    void sendCredentials();
  }

  async function submitOtp(e: React.FormEvent) {
    e.preventDefault();
    if (!challengeId) return;
    const code = digits.join("");
    if (code.length !== 6) {
      setError("Vui lòng nhập đủ 6 chữ số.");
      return;
    }
    setError(null);
    await run(async () => {
      try {
        const res = await loginStep(username.trim(), password, code, challengeId, rememberBrowser);
        if (!("otp_required" in res)) onAuthenticated();
      } catch (err) {
        fail(err, "Không xác nhận được mã.");
      }
    });
  }

  /** Nhận cả dán nguyên 6 số vào một ô. */
  function changeDigit(idx: number, raw: string) {
    const clean = raw.replace(/\D/g, "");
    const next = [...digits];
    if (clean.length > 1) {
      for (let i = 0; i < clean.length && idx + i < 6; i++) next[idx + i] = clean[i];
      otpRefs.current[Math.min(5, idx + clean.length - 1)]?.focus();
    } else {
      next[idx] = clean;
      if (clean && idx < 5) otpRefs.current[idx + 1]?.focus();
    }
    setDigits(next);
    triggerTypingPulse();
  }

  if (lockedAccount) {
    return (
      <AuthShell>
        <h1 className="tb-auth-title">Tài khoản đang bị khóa</h1>
        <p className="tb-auth-subtitle">Tài khoản {lockedAccount} không đăng nhập được</p>
        <AlertBanner tone="warn">
          Quản lý và IT đơn vị: liên hệ Admin của Trung tâm để mở khóa.
        </AlertBanner>
        <Button
          variant="secondary"
          size="lg"
          fullWidth
          autoFocus
          onClick={() => {
            setLockedAccount(null);
            setChallengeId(null);
            setPassword("");
            setError(null);
            clearSessionExpired();
          }}
        >
          Quay lại đăng nhập
        </Button>
      </AuthShell>
    );
  }

  if (challengeId) {
    return (
      <AuthShell active={shellActive} typing={typingPulse}>
        <h1 className="tb-auth-title">Nhập mã xác nhận</h1>
        <p className="tb-auth-subtitle">Đã gửi mã 6 số đến số điện thoại đã đăng ký</p>
        <form onSubmit={submitOtp}>
          <div className="tb-otp-row" role="group" aria-label="Mã xác nhận 6 chữ số">
            {digits.map((digit, idx) => (
              <input
                key={idx}
                ref={(el) => {
                  otpRefs.current[idx] = el;
                }}
                inputMode="numeric"
                autoComplete={idx === 0 ? "one-time-code" : "off"}
                aria-label={`Chữ số thứ ${idx + 1}`}
                className={`tb-otp-box${digit ? " tb-otp-box--filled" : ""}`}
                value={digit}
                onChange={(e) => changeDigit(idx, e.target.value)}
                onFocus={(e) => {
                  setFocusedField("otp");
                  e.target.select();
                }}
                onBlur={() => setFocusedField((cur) => (cur === "otp" ? null : cur))}
                onKeyDown={(e) => {
                  if (e.key === "Backspace" && !digits[idx] && idx > 0)
                    otpRefs.current[idx - 1]?.focus();
                }}
              />
            ))}
          </div>
          <p className="tb-auth-link tb-muted">
            {countdown > 0 ? (
              `Gửi lại mã sau ${formatCountdown(countdown)}`
            ) : (
              <Button variant="link" disabled={busy} onClick={() => void sendCredentials()}>
                Gửi lại mã
              </Button>
            )}
            {devOtp ? ` · Mã môi trường dev: ${devOtp}` : ""}
          </p>
          <label className="tb-remember-browser" htmlFor="login-remember-browser">
            <input
              id="login-remember-browser"
              type="checkbox"
              checked={rememberBrowser}
              onChange={(e) => setRememberBrowser(e.target.checked)}
            />
            <span>Nhớ trình duyệt này trong 30 ngày</span>
          </label>
          <p className="tb-auth-note">Không chọn nếu dùng máy tính chung.</p>
          {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
          <div className="tb-stack">
            <Button
              type="submit"
              size="lg"
              fullWidth
              disabled={busy}
              className={isOtpReady ? "tb-btn--ready" : ""}
            >
              {busy ? "Đang xác nhận..." : "Xác nhận"}
            </Button>
            <Button
              variant="secondary"
              size="lg"
              fullWidth
              disabled={busy}
              onClick={() => {
                setChallengeId(null);
                setDevOtp(null);
                setRememberBrowser(false);
                setError(null);
              }}
            >
              Quay lại
            </Button>
          </div>
        </form>
      </AuthShell>
    );
  }

  const passwordField = (
    <div
      className={[
        "tb-focus-stage",
        "tb-focus-stage--deep",
        passFocused ? "tb-focus-stage--active" : "",
        passFocused && showPassword ? "tb-focus-stage--beam" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="tb-focus-head">
        <label className="tb-label" htmlFor="login-password">
          Mật khẩu
        </label>
        <span className="tb-focus-hint" aria-live="polite">
          {showPassword ? "Đang hiện mật khẩu" : "Chế độ bảo mật"}
        </span>
      </div>
      <div
        className={[
          "tb-auth-input-wrap",
          passFocused ? "tb-auth-input-wrap--focused" : "",
          password ? "tb-auth-input-wrap--filled" : "",
          passFocused && showPassword ? "tb-auth-input-wrap--torch" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div className="tb-torch-beam" aria-hidden="true" />
        <span className="tb-input-lead-icon" aria-hidden="true">
          <Icon name="lock" size={18} />
        </span>
        <input
          id="login-password"
          type={showPassword ? "text" : "password"}
          className="tb-input tb-input--with-lead tb-input--with-toggle"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (error) setError(null);
            triggerTypingPulse();
          }}
          onFocus={() => setFocusedField("password")}
          onBlur={() => setFocusedField((cur) => (cur === "password" ? null : cur))}
          onKeyDown={(e) => {
            if (e.key === "Escape") (e.currentTarget as HTMLInputElement).blur();
          }}
          autoComplete="current-password"
          required
        />
        <button
          type="button"
          className={`tb-password-toggle${showPassword ? " tb-password-toggle--on" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setShowPassword((prev) => !prev);
            setFocusedField("password");
          }}
          aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
          title={showPassword ? "Ẩn mật khẩu" : "Soi mật khẩu"}
        >
          <Icon name={showPassword ? "eyeOff" : "eye"} size={18} />
        </button>
        <span className="tb-auth-input-track" aria-hidden="true" />
      </div>
    </div>
  );

  if (sessionExpired) {
    return (
      <AuthShell active={shellActive} typing={typingPulse} dimLevel={dimLevel}>
        <h1 className="tb-auth-title">Phiên làm việc đã hết</h1>
        <p className="tb-auth-subtitle">
          {lastSessionHint ?? "Vui lòng đăng nhập lại tài khoản của bạn"}
        </p>
        <AlertBanner tone="warn">Phiên tự hết sau 8 giờ. Đăng nhập lại để làm tiếp.</AlertBanner>
        <form className="tb-login-form" onSubmit={submitCredentials}>
          {passwordField}
          <label className="tb-remember-browser" htmlFor="login-remember-browser">
            <input
              id="login-remember-browser"
              type="checkbox"
              checked={rememberBrowser}
              onChange={(e) => setRememberBrowser(e.target.checked)}
            />
            <span>Nhớ trình duyệt này trong 30 ngày</span>
          </label>
          <p className="tb-auth-note">Không chọn nếu dùng máy tính chung.</p>
          {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
          <div className="tb-stack">
            <Button
              type="submit"
              size="lg"
              fullWidth
              disabled={busy || !username}
              className={isCredentialsReady ? "tb-btn--ready" : ""}
            >
              {busy ? "Đang đăng nhập..." : "Đăng nhập lại"}
            </Button>
            <Button
              variant="secondary"
              size="lg"
              fullWidth
              onClick={() => {
                clearSessionExpired();
                setUsername("");
                setPassword("");
                setError(null);
              }}
            >
              Dùng tài khoản khác
            </Button>
          </div>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell active={shellActive} typing={typingPulse} dimLevel={dimLevel}>
      <h1 className="tb-auth-title">Đăng nhập</h1>
      <p className="tb-auth-subtitle">Dành cho quản lý, IT và Admin</p>
      <form className="tb-login-form" onSubmit={submitCredentials}>
        <div
          className={[
            "tb-focus-stage",
            userFocused ? "tb-focus-stage--active" : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <div className="tb-focus-head">
            <label className="tb-label" htmlFor="login-username">
              Tài khoản
            </label>
          </div>
          <div
            className={[
              "tb-auth-input-wrap",
              userFocused ? "tb-auth-input-wrap--focused" : "",
              username.trim() ? "tb-auth-input-wrap--filled" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <span className="tb-input-lead-icon" aria-hidden="true">
              <Icon name="users" size={18} />
            </span>
            <input
              id="login-username"
              className="tb-input tb-input--with-lead"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (error) setError(null);
                triggerTypingPulse();
              }}
              onFocus={() => setFocusedField("username")}
              onBlur={() => setFocusedField((cur) => (cur === "username" ? null : cur))}
              onKeyDown={(e) => {
                if (e.key === "Escape") (e.currentTarget as HTMLInputElement).blur();
              }}
              autoComplete="username"
              required
            />
            <span className="tb-auth-input-track" aria-hidden="true" />
          </div>
        </div>
        {passwordField}
        <div className="tb-auth-link">
          <Button variant="link" onClick={() => onNavigate("/forgot-password")}>
            Quên mật khẩu
          </Button>
        </div>
        {error ? <AlertBanner tone="error">{error}</AlertBanner> : null}
        <Button
          type="submit"
          size="lg"
          fullWidth
          disabled={busy}
          className={isCredentialsReady ? "tb-btn--ready" : ""}
        >
          {busy ? "Đang kiểm tra..." : "Tiếp tục"}
        </Button>
        <p className="tb-auth-note">
          Nhân viên xe và thu ngân đăng nhập trên máy POS, máy quầy hoặc App Nhân viên.
        </p>
      </form>
      <div className="tb-auth-apps">
        <AppDownloads />
      </div>
    </AuthShell>
  );
}
