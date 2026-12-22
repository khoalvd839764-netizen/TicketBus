import React, { useEffect, useMemo, useState } from "react";
import { ApiError, createApiClient, type HealthResponse, type TokenResponse } from "@ticketbus/api-client";
import { colors, fonts } from "@ticketbus/tokens";

export function App() {
  const mode = (import.meta.env.VITE_API_MODE === "mock" ? "mock" : "real") as "mock" | "real";
  const baseUrl = import.meta.env.VITE_API_BASE_URL || "";

  const api = useMemo(() => createApiClient({ baseUrl, mode, client: "admin" }), [baseUrl, mode]);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthErr, setHealthErr] = useState<string | null>(null);
  const [username, setUsername] = useState("admin1");
  const [password, setPassword] = useState("");
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [session, setSession] = useState<TokenResponse["session"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function checkHealth() {
    setHealthErr(null);
    try {
      const h = await api.health();
      setHealth(h);
    } catch (err) {
      setHealth(null);
      setHealthErr(err instanceof Error ? err.message : "Không kết nối được backend");
    }
  }

  useEffect(() => {
    void checkHealth();
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.staffLogin(
        "admin",
        username,
        password,
        otpChallengeId ? otpCode : undefined,
        otpChallengeId ?? undefined,
      );
      if ("otp_required" in res && res.otp_required) {
        setOtpChallengeId(res.challenge_id);
        setDevOtp(res.dev_otp ?? null);
        if (res.dev_otp) setOtpCode(res.dev_otp);
      } else {
        setSession((res as TokenResponse).session);
        setOtpChallengeId(null);
        setDevOtp(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? `${err.problem.code}: ${err.problem.detail}` : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="tb-shell">
      <section className="tb-card" style={{ borderColor: colors.vangDong }}>
        <h1 className="tb-brand">TicketBus</h1>
        <p className="tb-subtitle">
          Web Admin — Khung Đợt 1 · Font: {fonts.body} · Chế độ API: <strong>{mode}</strong>
        </p>

        <div className="tb-status">
          <span>Trạng thái backend</span>
          {health ? (
            <span className="tb-badge tb-badge-ok">
              {health.status.toUpperCase()} · DB {health.db}
            </span>
          ) : (
            <span className="tb-badge tb-badge-err">{healthErr ? "Mất kết nối" : "Đang kiểm..."}</span>
          )}
        </div>

        {session ? (
          <div className="tb-msg tb-msg-ok">
            <div>
              <strong>Đăng nhập thành công (Xác nhận phiên)</strong>
            </div>
            <div>Người dùng: {session.full_name || session.phone_masked}</div>
            <div>
              Vai trò: {session.roles.map((r) => (r.scope ? `${r.role} (${r.scope})` : r.role)).join(", ")}
            </div>
            <div>Mã phiên: {session.session_id}</div>
            <button
              type="button"
              className="tb-btn tb-btn-secondary"
              onClick={() => setSession(null)}
            >
              Đóng màn phiên
            </button>
          </div>
        ) : (
          <form onSubmit={handleLogin}>
            <div className="tb-field">
              <label htmlFor="username">Tài khoản</label>
              <input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
              />
            </div>
            <div className="tb-field">
              <label htmlFor="password">Mật khẩu</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu nhân viên"
                autoComplete="current-password"
              />
            </div>
            {otpChallengeId ? (
              <div className="tb-field">
                <label htmlFor="otp">
                  Mã OTP xác thực {devOtp ? `(dev: ${devOtp})` : ""}
                </label>
                <input
                  id="otp"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="6 chữ số"
                />
              </div>
            ) : null}
            <button type="submit" className="tb-btn" disabled={busy}>
              {busy ? "Đang xử lý..." : otpChallengeId ? "Xác nhận OTP" : "Đăng nhập Web Admin"}
            </button>
            <button type="button" className="tb-btn tb-btn-secondary" onClick={checkHealth}>
              Kiểm lại kết nối backend
            </button>
          </form>
        )}

        {error ? <div className="tb-msg tb-msg-err">{error}</div> : null}

        <div className="tb-meta">
          <span>Không có ô chọn đơn vị</span>
          <span>@ticketbus/tokens</span>
        </div>
      </section>
    </main>
  );
}
