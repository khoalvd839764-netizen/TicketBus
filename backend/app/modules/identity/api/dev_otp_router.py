"""Trang Web Dev và API xem mã OTP in-memory (chỉ bật ở APP_ENV=dev/demo)."""
from __future__ import annotations

import hmac
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Header, Query
from fastapi.responses import HTMLResponse

from app.core.config import get_settings
from app.core.dev_otp_inbox import clear_otps, list_otps
from app.core.errors import ProblemException
from app.core.security import public_endpoint

router = APIRouter(tags=["dev-otp"])

_DEV_OTP_HTML = """<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>TicketBus · Hộp thư OTP Dev</title>
  <style>
    :root {
      --bg: #f4f6f9;
      --card: #ffffff;
      --text: #0f172a;
      --muted: #64748b;
      --border: #e2e8f0;
      --accent: #2563eb;
      --accent-hover: #1d4ed8;
      --ok-bg: #dcfce7;
      --ok-fg: #166534;
      --used-bg: #e0f2fe;
      --used-fg: #075985;
      --exp-bg: #fee2e2;
      --exp-fg: #991b1b;
      --danger: #dc2626;
      --danger-bg: #fef2f2;
      --radius: 12px;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--sans);
      background: var(--bg);
      color: var(--text);
      -webkit-font-smoothing: antialiased;
    }
    .wrap {
      max-width: 960px;
      margin: 0 auto;
      padding: 16px;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 16px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .brand h1 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .env-badge {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      padding: 3px 8px;
      border-radius: 999px;
      background: #dbeafe;
      color: #1e40af;
    }
    .env-badge.demo {
      background: #fef3c7;
      color: #92400e;
    }
    .status-line {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: var(--muted);
      margin-top: 2px;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #22c55e;
      display: inline-block;
    }
    .dot.paused { background: #f59e0b; }
    .dot.err { background: var(--danger); }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    button {
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--card);
      color: var(--text);
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s, transform 0.05s;
    }
    button:hover { background: #f8fafc; border-color: #cbd5e1; }
    button:active { transform: translateY(1px); }
    button.primary {
      background: var(--accent);
      border-color: var(--accent);
      color: #fff;
    }
    button.primary:hover { background: var(--accent-hover); }
    button.danger {
      color: var(--danger);
      background: var(--danger-bg);
      border-color: #fecaca;
    }
    button.danger:hover { background: #fee2e2; }
    .panel {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px;
      margin-bottom: 14px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    }
    .token-box {
      border-color: #bfdbfe;
      background: #eff6ff;
    }
    .token-box h2 {
      margin: 0 0 6px;
      font-size: 15px;
    }
    .token-box p {
      margin: 0 0 10px;
      font-size: 13px;
      color: #334155;
    }
    .token-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .token-row input {
      flex: 1 1 220px;
    }
    .token-err {
      color: var(--danger);
      font-size: 13px;
      font-weight: 500;
      margin-top: 8px;
    }
    .filters {
      display: grid;
      grid-template-columns: 1fr 220px auto;
      gap: 10px;
      align-items: center;
    }
    input[type="text"], input[type="search"], input[type="password"], select {
      font: inherit;
      font-size: 14px;
      padding: 9px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: #fff;
      color: var(--text);
      width: 100%;
    }
    input:focus, select:focus {
      outline: none;
      border-color: var(--accent);
      box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
    }
    .meta-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      color: var(--muted);
      margin-bottom: 10px;
      padding: 0 2px;
    }
    .list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .otp-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px 16px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
    }
    .otp-card.inactive { opacity: 0.72; }
    .otp-left {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 210px;
      flex: 1 1 260px;
    }
    .otp-top-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .phone {
      font-family: var(--mono);
      font-size: 15px;
      font-weight: 700;
      color: var(--text);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      font-size: 12px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 999px;
      white-space: nowrap;
    }
    .badge.purpose { background: #f1f5f9; color: #334155; }
    .badge.ok { background: var(--ok-bg); color: var(--ok-fg); }
    .badge.used { background: var(--used-bg); color: var(--used-fg); }
    .badge.expired, .badge.locked { background: var(--exp-bg); color: var(--exp-fg); }
    .otp-sub {
      font-size: 12px;
      color: var(--muted);
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .otp-sub code {
      font-family: var(--mono);
      font-size: 11px;
      background: #f8fafc;
      padding: 1px 5px;
      border-radius: 4px;
      border: 1px solid var(--border);
    }
    .otp-right {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .otp-code {
      font-family: var(--mono);
      font-size: 30px;
      font-weight: 800;
      letter-spacing: 0.12em;
      color: var(--text);
      background: #f8fafc;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 6px 14px;
      font-variant-numeric: tabular-nums;
      user-select: all;
      line-height: 1.2;
    }
    .otp-card.ok .otp-code {
      color: var(--accent);
      background: #eff6ff;
      border-color: #bfdbfe;
    }
    .copy-btn {
      min-width: 78px;
      padding: 10px 14px;
    }
    .copy-btn.copied {
      background: var(--ok-bg);
      border-color: #86efac;
      color: var(--ok-fg);
    }
    .empty {
      text-align: center;
      padding: 36px 16px;
      color: var(--muted);
      font-size: 14px;
      background: var(--card);
      border: 1px dashed #cbd5e1;
      border-radius: var(--radius);
    }
    .hidden { display: none !important; }
    @media (max-width: 640px) {
      .wrap { padding: 12px; }
      .filters { grid-template-columns: 1fr; }
      .otp-right {
        width: 100%;
        justify-content: space-between;
      }
      .otp-code {
        flex: 1;
        text-align: center;
        font-size: 26px;
      }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <div class="brand">
          <h1>TicketBus · Hộp thư OTP</h1>
          <span id="envBadge" class="env-badge">DEV</span>
        </div>
        <div class="status-line">
          <span id="statusDot" class="dot"></span>
          <span id="statusText">Đang tải...</span>
        </div>
      </div>
      <div class="actions">
        <button id="toggleBtn" type="button">Tạm dừng</button>
        <button id="refreshBtn" type="button">Làm mới</button>
        <button id="clearBtn" type="button" class="danger">Xóa danh sách</button>
        <button id="logoutTokenBtn" type="button" class="hidden">Đổi token</button>
      </div>
    </header>

    <section id="tokenPanel" class="panel token-box hidden">
      <h2>Cần mã truy cập (DEV_OTP_TOKEN)</h2>
      <p>Server đã bật bảo vệ cho trang OTP dev. Nhập token để xem danh sách (chỉ lưu trong <code>sessionStorage</code> của tab này).</p>
      <form id="tokenForm" class="token-row">
        <input id="tokenInput" type="password" placeholder="Nhập DEV_OTP_TOKEN..." autocomplete="off" required />
        <button type="submit" class="primary">Mở khóa</button>
      </form>
      <div id="tokenErr" class="token-err hidden"></div>
    </section>

    <section class="panel">
      <div class="filters">
        <input id="phoneFilter" type="search" placeholder="Tìm theo số điện thoại (vd: 0901 hoặc 5678)..." />
        <select id="purposeFilter">
          <option value="">Tất cả mục đích</option>
          <option value="LOGIN">Đăng nhập (LOGIN)</option>
          <option value="RESET_PASSWORD">Quên mật khẩu (RESET_PASSWORD)</option>
          <option value="CHANGE_DEVICE">Đổi thiết bị (CHANGE_DEVICE)</option>
          <option value="REPORT_LOST">Báo mất thẻ (REPORT_LOST)</option>
          <option value="CARD_ISSUE">Cấp thẻ mới (CARD_ISSUE)</option>
          <option value="REPLACE_CARD">Đổi / cấp lại thẻ (REPLACE_CARD)</option>
          <option value="LOOKUP">Tra cứu khách hàng (LOOKUP)</option>
        </select>
        <button id="resetFilterBtn" type="button">Bỏ lọc</button>
      </div>
    </section>

    <div class="meta-bar">
      <span id="countText">0 mã OTP</span>
      <span>Tự làm mới mỗi 2,5 giây · Tối đa 200 mã gần nhất trong RAM</span>
    </div>

    <main id="list" class="list">
      <div class="empty">Chưa có mã OTP nào.</div>
    </main>
  </div>

  <script>
    const TOKEN_KEY = "tb_dev_otp_token";
    const REFRESH_MS = 2500;
    const PURPOSE_LABELS = {
      LOGIN: "Đăng nhập",
      RESET_PASSWORD: "Quên mật khẩu",
      CHANGE_DEVICE: "Đổi thiết bị",
      REPORT_LOST: "Báo mất thẻ",
      CARD_ISSUE: "Cấp thẻ mới",
      REPLACE_CARD: "Đổi / cấp lại thẻ",
      LOOKUP: "Tra cứu khách hàng",
    };

    let paused = false;
    let needsToken = false;
    let serverOffsetMs = 0;
    let lastItems = [];
    let fetchTimer = null;
    let filterTimer = null;
    let lastSig = null;   // dữ liệu đang hiển thị, để không dựng lại DOM vô ích
    let reqSeq = 0;       // chỉ nhận phản hồi của lần gọi mới nhất
    let pending = false;  // đang chờ phản hồi thì bộ hẹn giờ không gọi chồng

    const $ = (id) => document.getElementById(id);
    const envBadge = $("envBadge");
    const statusDot = $("statusDot");
    const statusText = $("statusText");
    const toggleBtn = $("toggleBtn");
    const refreshBtn = $("refreshBtn");
    const clearBtn = $("clearBtn");
    const logoutTokenBtn = $("logoutTokenBtn");
    const tokenPanel = $("tokenPanel");
    const tokenForm = $("tokenForm");
    const tokenInput = $("tokenInput");
    const tokenErr = $("tokenErr");
    const phoneFilter = $("phoneFilter");
    const purposeFilter = $("purposeFilter");
    const resetFilterBtn = $("resetFilterBtn");
    const countText = $("countText");
    const listEl = $("list");

    function getToken() {
      try { return sessionStorage.getItem(TOKEN_KEY) || ""; } catch { return ""; }
    }
    function setToken(val) {
      try {
        if (val) sessionStorage.setItem(TOKEN_KEY, val);
        else sessionStorage.removeItem(TOKEN_KEY);
      } catch {}
    }

    // Link chia sẻ dạng #token=...: phần sau # không gửi lên server. Đọc xong thì xóa khỏi thanh địa chỉ
    function initTokenFromHash() {
      const m = window.location.hash.match(/[#&]token=([^&]*)/);
      if (!m) return false;
      let t = m[1];
      try { t = decodeURIComponent(t); } catch {}
      window.history.replaceState({}, "", window.location.pathname + window.location.search);
      if (!t) return false;
      setToken(t);
      return true;
    }
    initTokenFromHash();

    function esc(str) {
      return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    function nowServerMs() {
      return Date.now() + serverOffsetMs;
    }

    function fmtTime(iso) {
      if (!iso) return "";
      const d = new Date(iso);
      return d.toLocaleTimeString("vi-VN", { hour12: false });
    }

    function fmtCountdown(sec) {
      if (sec <= 0) return "0:00";
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      return m + ":" + String(s).padStart(2, "0");
    }

    function getStatus(item) {
      if (item.used_at) return "used";
      if (item.locked) return "locked";
      const leftMs = new Date(item.expires_at).getTime() - nowServerMs();
      return leftMs > 0 ? "ok" : "expired";
    }

    function updateStatusUI(mode, msg) {
      statusDot.className = "dot" + (mode === "paused" ? " paused" : mode === "err" ? " err" : "");
      statusText.textContent = msg;
    }

    function headers() {
      const h = {};
      const tok = getToken();
      if (tok) h["X-Dev-Otp-Token"] = tok;
      return h;
    }

    function render() {
      countText.textContent = lastItems.length + " mã OTP";
      const sig = JSON.stringify(lastItems);
      if (sig === lastSig) return;
      lastSig = sig;
      if (!lastItems.length) {
        listEl.innerHTML = '<div class="empty">Chưa có mã OTP nào khớp bộ lọc.</div>';
        return;
      }
      const html = lastItems.map((item) => {
        const st = getStatus(item);
        const leftSec = Math.max(0, Math.ceil((new Date(item.expires_at).getTime() - nowServerMs()) / 1000));
        const purposeLabel = PURPOSE_LABELS[item.purpose] || item.purpose;
        const badgeText = { ok: "Còn hạn", used: "Đã dùng", locked: "Đã khóa", expired: "Hết hạn" }[st];
        const subTime = st === "ok"
          ? "Còn " + fmtCountdown(leftSec)
          : st === "used"
            ? "Dùng lúc " + fmtTime(item.used_at)
            : st === "locked"
              ? "Nhập sai quá số lần"
              : "Hết hạn lúc " + fmtTime(item.expires_at);
        const shortId = String(item.challenge_id || "").slice(0, 8);
        return (
          '<article class="otp-card ' + (st === "ok" ? "ok" : "inactive") + '" data-exp="' + esc(item.expires_at) + '" data-final="' + (st === "used" || st === "locked" ? "1" : "0") + '">' +
            '<div class="otp-left">' +
              '<div class="otp-top-meta">' +
                '<span class="phone">' + esc(item.phone) + '</span>' +
                '<span class="badge purpose" title="' + esc(item.purpose) + '">' + esc(purposeLabel) + '</span>' +
                '<span class="badge ' + st + '">' + badgeText + '</span>' +
              '</div>' +
              '<div class="otp-sub">' +
                '<span>Gửi lúc ' + esc(fmtTime(item.created_at)) + '</span>' +
                '<span class="js-countdown">' + esc(subTime) + '</span>' +
                '<code>#' + esc(shortId) + '</code>' +
              '</div>' +
            '</div>' +
            '<div class="otp-right">' +
              '<div class="otp-code" aria-label="Mã OTP">' + esc(item.code) + '</div>' +
              '<button type="button" class="copy-btn" data-copy="' + esc(item.code) + '">Copy</button>' +
            '</div>' +
          '</article>'
        );
      }).join("");
      listEl.innerHTML = html;
    }

    function tickCountdowns() {
      const cards = listEl.querySelectorAll(".otp-card");
      cards.forEach((card) => {
        if (card.dataset.final === "1") return;
        const expMs = new Date(card.dataset.exp).getTime();
        const leftSec = Math.max(0, Math.ceil((expMs - nowServerMs()) / 1000));
        const cdEl = card.querySelector(".js-countdown");
        if (leftSec > 0) {
          if (cdEl) cdEl.textContent = "Còn " + fmtCountdown(leftSec);
        } else if (card.classList.contains("ok")) {
          card.classList.remove("ok");
          card.classList.add("inactive");
          const badge = card.querySelector(".badge.ok");
          if (badge) {
            badge.className = "badge expired";
            badge.textContent = "Hết hạn";
          }
          if (cdEl) cdEl.textContent = "Hết hạn lúc " + fmtTime(card.dataset.exp);
        }
      });
    }

    async function copyText(text, btn) {
      let ok = false;
      if (navigator.clipboard && window.isSecureContext) {
        try {
          await navigator.clipboard.writeText(text);
          ok = true;
        } catch {}
      }
      if (!ok) {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try { ok = document.execCommand("copy"); } catch {}
        document.body.removeChild(ta);
      }
      if (ok && btn) {
        const prev = btn.textContent;
        btn.textContent = "Đã copy";
        btn.classList.add("copied");
        setTimeout(() => {
          btn.textContent = prev;
          btn.classList.remove("copied");
        }, 1200);
      }
    }

    listEl.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-copy]");
      if (btn) copyText(btn.getAttribute("data-copy"), btn);
    });

    async function loadOtps() {
      const params = new URLSearchParams({ limit: "100" });
      const p = phoneFilter.value.trim();
      const pur = purposeFilter.value.trim();
      if (p) params.set("phone", p);
      if (pur) params.set("purpose", pur);

      const seq = ++reqSeq;
      pending = true;
      try {
        const res = await fetch("/api/v1/dev/otps?" + params.toString(), {
          headers: headers(),
          cache: "no-store",
        });
        if (seq !== reqSeq) return;
        if (res.status === 401 || res.status === 403) {
          needsToken = true;
          tokenPanel.classList.remove("hidden");
          logoutTokenBtn.classList.add("hidden");
          let msg = "Vui lòng nhập DEV_OTP_TOKEN để tiếp tục.";
          let code = "";
          try {
            const err = await res.json();
            if (err && err.detail) msg = err.detail;
            if (err && err.code) code = err.code;
          } catch {}
          if (seq !== reqSeq) return;
          // Chưa nhập token thì không báo lỗi; các lỗi khác (vd server chưa cấu hình) luôn phải hiện
          if (getToken() || code !== "DEV_OTP_TOKEN_REQUIRED") {
            tokenErr.textContent = msg;
            tokenErr.classList.remove("hidden");
          } else {
            tokenErr.classList.add("hidden");
          }
          lastItems = [];
          render();
          updateStatusUI("err", code === "DEV_OTP_TOKEN_NOT_CONFIGURED"
            ? "Server chưa cấu hình token" : "Đang chờ token xác thực");
          return;
        }
        if (!res.ok) {
          updateStatusUI("err", "Lỗi tải dữ liệu (HTTP " + res.status + ")");
          return;
        }
        const data = await res.json();
        if (seq !== reqSeq) return;
        needsToken = false;
        tokenPanel.classList.add("hidden");
        tokenErr.classList.add("hidden");
        logoutTokenBtn.classList.toggle("hidden", !data.token_required);

        const env = String(data.env || "dev").toUpperCase();
        envBadge.textContent = env;
        envBadge.className = "env-badge" + (env === "DEMO" ? " demo" : "");

        if (data.server_time) {
          serverOffsetMs = new Date(data.server_time).getTime() - Date.now();
        }
        lastItems = Array.isArray(data.items) ? data.items : [];
        render();
        const t = new Date().toLocaleTimeString("vi-VN", { hour12: false });
        updateStatusUI(paused ? "paused" : "live", (paused ? "Đang tạm dừng · " : "Tự cập nhật · ") + "Cập nhật " + t);
      } catch {
        if (seq === reqSeq) updateStatusUI("err", "Không kết nối được backend");
      } finally {
        if (seq === reqSeq) pending = false;
      }
    }

    function schedule() {
      if (fetchTimer) clearInterval(fetchTimer);
      fetchTimer = setInterval(() => {
        if (!paused && !needsToken && !document.hidden && !pending) loadOtps();
      }, REFRESH_MS);
    }

    toggleBtn.addEventListener("click", () => {
      paused = !paused;
      toggleBtn.textContent = paused ? "Tiếp tục" : "Tạm dừng";
      updateStatusUI(paused ? "paused" : "live", paused ? "Đang tạm dừng" : "Đang tự cập nhật");
      if (!paused) loadOtps();
    });

    refreshBtn.addEventListener("click", () => loadOtps());

    clearBtn.addEventListener("click", async () => {
      if (!confirm("Xóa toàn bộ danh sách OTP tạm trong RAM?")) return;
      // Bỏ phản hồi đang bay, kẻo danh sách cũ hiện lại sau khi xóa
      reqSeq++;
      pending = false;
      try {
        const res = await fetch("/api/v1/dev/otps", {
          method: "DELETE",
          headers: headers(),
        });
        if (res.ok) {
          reqSeq++;  // lượt tải gọi trong lúc đang xóa cũng là dữ liệu cũ
          pending = false;
          lastItems = [];
          render();
          updateStatusUI(paused ? "paused" : "live", "Đã xóa danh sách");
        } else if (res.status === 401 || res.status === 403) {
          loadOtps();
        } else {
          updateStatusUI("err", "Không xóa được (HTTP " + res.status + ")");
        }
      } catch {
        updateStatusUI("err", "Không kết nối được backend");
      }
    });

    tokenForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = tokenInput.value.trim();
      if (!val) return;
      setToken(val);
      tokenInput.value = "";
      needsToken = false;
      loadOtps();
    });

    logoutTokenBtn.addEventListener("click", () => {
      setToken("");
      loadOtps();
    });

    phoneFilter.addEventListener("input", () => {
      if (filterTimer) clearTimeout(filterTimer);
      filterTimer = setTimeout(loadOtps, 180);
    });
    purposeFilter.addEventListener("change", loadOtps);
    resetFilterBtn.addEventListener("click", () => {
      phoneFilter.value = "";
      purposeFilter.value = "";
      loadOtps();
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !paused && !needsToken) loadOtps();
    });

    // Dán link #token=... vào tab đang mở thì trang không tải lại
    window.addEventListener("hashchange", () => {
      if (initTokenFromHash()) {
        needsToken = false;
        loadOtps();
      }
    });

    setInterval(tickCountdowns, 1000);
    loadOtps();
    schedule();
  </script>
</body>
</html>
"""


def _require_mock_services() -> None:
    if not get_settings().mock_services:
        raise ProblemException(
            status=404,
            code="NOT_FOUND",
            title="Không tìm thấy",
            detail="Trang không tồn tại.",
        )


def _require_dev_otp_token(header_token: str | None) -> bool:
    """Trả True nếu đã kiểm token. Chỉ `dev` được để trống; `demo` thiếu cấu hình thì đóng."""
    settings = get_settings()
    expected = settings.dev_otp_token.strip()
    if not expected:
        if settings.is_dev:
            return False
        raise ProblemException(
            status=403,
            code="DEV_OTP_TOKEN_NOT_CONFIGURED",
            title="Chưa cấu hình token",
            detail=(
                "Server chưa đặt DEV_OTP_TOKEN. Chạy `bash scripts/tb.sh init` rồi bật lại "
                "(nếu .env đã có dòng DEV_OTP_TOKEN= để trống thì xóa dòng đó trước)."
            ),
        )
    provided = (header_token or "").strip()
    if not provided:
        raise ProblemException(
            status=401,
            code="DEV_OTP_TOKEN_REQUIRED",
            title="Thiếu token",
            detail=(
                "Cần cung cấp DEV_OTP_TOKEN qua header X-Dev-Otp-Token "
                "(trên trang /dev-otp: nhập vào ô token hoặc mở /dev-otp#token=...)."
            ),
        )
    if not hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
        raise ProblemException(
            status=403,
            code="DEV_OTP_TOKEN_INVALID",
            title="Sai token",
            detail="DEV_OTP_TOKEN không chính xác.",
        )
    return True


@router.get("/api/v1/dev/otps")
@public_endpoint
def get_dev_otps(
    phone: str | None = Query(default=None, max_length=32),
    purpose: str | None = Query(default=None, max_length=40),
    limit: int = Query(default=50, ge=1, le=200),
    x_dev_otp_token: str | None = Header(default=None, alias="X-Dev-Otp-Token"),
) -> dict[str, Any]:
    _require_mock_services()
    token_required = _require_dev_otp_token(x_dev_otp_token)
    settings = get_settings()
    return {
        "items": list_otps(phone=phone, purpose=purpose, limit=limit),
        "env": settings.app_env,
        "token_required": token_required,
        "server_time": datetime.now(timezone.utc).isoformat(),
    }


@router.delete("/api/v1/dev/otps")
@public_endpoint
def delete_dev_otps(
    x_dev_otp_token: str | None = Header(default=None, alias="X-Dev-Otp-Token"),
) -> dict[str, Any]:
    _require_mock_services()
    _require_dev_otp_token(x_dev_otp_token)
    return {"cleared": clear_otps()}


@router.get("/dev-otp", response_class=HTMLResponse)
@public_endpoint
def dev_otp_page() -> HTMLResponse:
    _require_mock_services()
    return HTMLResponse(content=_DEV_OTP_HTML, headers={"Cache-Control": "no-store"})
