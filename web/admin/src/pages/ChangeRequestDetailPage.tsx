import React, { useCallback, useState } from "react";
import type { ChangeRequestItem } from "@ticketbus/api-client";
import {
  AlertBanner,
  Badge,
  Button,
  FormField,
  PageHeader,
  StateView,
} from "../components";
import { passName, policyName, policyText } from "../features/policies";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { formatDayTime } from "../features/format";
import { useResource } from "../features/list/useResource";
import { reenabledMethods, routeFieldLabel, routeFieldText } from "../features/routes/routeChange";
import { summarizeChangeTitle } from "./ChangeRequestsPage";

export interface ChangeRequestDetailPageProps {
  requestId: string;
  onNavigate: (path: string) => void;
}

export function formatDateVn(iso: string | null): string {
  if (!iso) return "Ngay khi duyệt";
  return iso.split("-").reverse().join("/");
}

export function buildComparisonRows(item: ChangeRequestItem): Array<{ label: string; before: string; after: string; diff: string }> {
  const b = (item.before ?? {}) as Record<string, unknown>;
  const a = (item.after ?? {}) as Record<string, unknown>;

  if (item.kind === "REFUND") {
    const amt = Number(a.refund_amount ?? 0);
    const ref30 = Number(b.refunded_30d ?? 0);
    const lim = Number(b.limit ?? 100000);
    return [
      {
        label: `Khiếu nại #${String(a.complaint_number ?? item.complaint_id ?? "")}`,
        before: `${ref30.toLocaleString("vi-VN")}đ (đã hoàn 30 ngày)`,
        after: `${amt.toLocaleString("vi-VN")}đ (lần này)`,
        diff: `Ngưỡng ${lim.toLocaleString("vi-VN")}đ`,
      },
    ];
  }

  if (item.kind === "PAYEE") {
    const labels = { bank_bin: "Mã ngân hàng (BIN)", account_number: "Số tài khoản", account_name: "Chủ tài khoản" };
    return Object.entries(labels).map(([key, label]) => {
      const before = String(b[key] ?? "—");
      const after = String(a[key] ?? "—");
      return { label, before, after, diff: before === after ? "Không đổi" : "Thay đổi" };
    });
  }

  if (item.kind === "FARE" && item.target_key.startsWith("fare_stop_bands:")) {
    const bBands = Array.isArray(b.bands) ? (b.bands as Array<{ from_stops: number; to_stops: number | null; fare: number }>) : [];
    const aBands = Array.isArray(a.bands) ? (a.bands as Array<{ from_stops: number; to_stops: number | null; fare: number }>) : [];
    const maxLen = Math.max(bBands.length, aBands.length);
    const rows = [];
    for (let i = 0; i < maxLen; i++) {
      const bb = bBands[i];
      const aa = aBands[i];
      const lbl = aa
        ? aa.to_stops
          ? `${aa.from_stops} đến ${aa.to_stops} trạm`
          : `Trên ${aa.from_stops - 1} trạm`
        : bb
          ? bb.to_stops
            ? `${bb.from_stops} đến ${bb.to_stops} trạm`
            : `Trên ${bb.from_stops - 1} trạm`
          : `Bậc ${i + 1}`;
      const oldVal = bb ? Number(bb.fare) : 0;
      const newVal = aa ? Number(aa.fare) : 0;
      const d = newVal - oldVal;
      rows.push({
        label: lbl,
        before: bb ? `${oldVal.toLocaleString("vi-VN")}đ` : "—",
        after: aa ? `${newVal.toLocaleString("vi-VN")}đ` : "—",
        diff: d === 0 ? "Không đổi" : `${d > 0 ? "+" : ""}${d.toLocaleString("vi-VN")}đ`,
      });
    }
    return rows;
  }

  if (item.kind === "FARE" && item.target_key.startsWith("fare_group:new:")) {
    const bands = Array.isArray(a.bands) ? (a.bands as Array<{ from_stops: number; to_stops: number | null; fare: number }>) : [];
    const money = (v: unknown) => `${Number(v).toLocaleString("vi-VN")}đ`;
    return [
      { label: "Tên nhóm", before: "—", after: String(a.name), diff: "Nhóm mới" },
      { label: "Giá vé lượt", before: "—", after: money(a.base_fare), diff: "Mới" },
      ...bands.map((band) => ({
        label: band.to_stops ? `${band.from_stops} đến ${band.to_stops} trạm` : `Từ ${band.from_stops} trạm trở lên`,
        before: "—",
        after: money(band.fare),
        diff: "Mới",
      })),
    ];
  }

  if (item.kind === "FARE" && item.target_key.startsWith("fare_group:")) {
    const oldVal = Number(b.base_fare ?? 0);
    const newVal = Number(a.base_fare ?? 0);
    const d = newVal - oldVal;
    return [
      {
        label: String(b.name ?? a.name ?? "Giá cơ bản"),
        before: `${oldVal.toLocaleString("vi-VN")}đ`,
        after: `${newVal.toLocaleString("vi-VN")}đ`,
        diff: d === 0 ? "Không đổi" : `${d > 0 ? "+" : ""}${d.toLocaleString("vi-VN")}đ`,
      },
    ];
  }

  if (item.kind === "FARE" && item.target_key.startsWith("pass_price:")) {
    const oldVal = Number(b.price ?? 0);
    const newVal = Number(a.price ?? 0);
    const d = newVal - oldVal;
    return [
      {
        label: `Vé ${passName(String(a.kind ?? b.kind ?? ""))}`,
        before: `${oldVal.toLocaleString("vi-VN")}đ`,
        after: `${newVal.toLocaleString("vi-VN")}đ`,
        diff: d === 0 ? "Không đổi" : `${d > 0 ? "+" : ""}${d.toLocaleString("vi-VN")}đ`,
      },
    ];
  }

  if (item.kind === "POLICY") {
    if (item.target_key === "policies:batch") {
      const bp = (b.policies ?? {}) as Record<string, string>;
      const ap = (a.policies ?? {}) as Record<string, string>;
      return Object.keys(ap).map((k) => ({
        label: policyName(k),
        before: bp[k] == null ? "—" : policyText(k, String(bp[k])),
        after: ap[k] == null ? "—" : policyText(k, String(ap[k])),
        diff: bp[k] === ap[k] ? "Không đổi" : "Cập nhật",
      }));
    }
    return [
      {
        label: policyName(String(a.key ?? b.key ?? item.target_key.replace(/^policy:/, ""))),
        before: b.value == null ? "—" : policyText(String(a.key ?? b.key), String(b.value)),
        after: a.value == null ? "—" : policyText(String(a.key ?? b.key), String(a.value)),
        diff: b.value === a.value ? "Không đổi" : "Cập nhật",
      },
    ];
  }

  if (item.kind === "ROUTE") {
    // Trường không có trong `after` là giữ nguyên, không liệt kê
    return Object.keys(a).map((k) => {
      const before = routeFieldText(k, b[k]);
      const after = routeFieldText(k, a[k]);
      return { label: routeFieldLabel(k), before, after, diff: before === after ? "Không đổi" : "Thay đổi" };
    });
  }

  if (item.kind === "COMPANY") {
    const ct = (a.contract ?? a) as Record<string, unknown>;
    const rows = [
      { label: "Mục đơn vị", before: "—", after: String(a.name ?? item.target_key), diff: "Hồ sơ" },
    ];
    if (a.business_code) rows.push({ label: "Mã số doanh nghiệp", before: "—", after: String(a.business_code), diff: "Mới" });
    if (a.license_no) rows.push({ label: "Giấy phép vận tải", before: "—", after: String(a.license_no), diff: "Mới" });
    if (ct.contract_no) rows.push({ label: "Số hợp đồng", before: "—", after: `${String(ct.contract_no)} (${String(ct.starts_on ?? "")} → ${String(ct.ends_on ?? "")})`, diff: "Hợp đồng" });
    return rows;
  }

  const keys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)]));
  return keys
    .filter((k) => k !== "subsidized")
    .map((k) => ({
      label: k,
      before: b[k] == null ? "—" : String(b[k]),
      after: a[k] == null ? "—" : String(a[k]),
      diff: String(b[k] ?? "") === String(a[k] ?? "") ? "Không đổi" : "Thay đổi",
    }));
}

export function ChangeRequestDetailPage({ requestId, onNavigate }: ChangeRequestDetailPageProps) {
  const { api } = useAuth();
  const [rejectReason, setRejectReason] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const { busy, run } = useAsyncAction();

  const res = useResource<ChangeRequestItem>(
    useCallback(() => api.getChangeRequest(requestId), [api, requestId]),
  );

  if (res.loading && !res.data) return <StateView kind="loading" />;
  if (res.error || !res.data) {
    return (
      <section className="tb-page">
        <StateView kind="error" message={errorText(res.error, "Không tìm thấy yêu cầu thay đổi.")} />
        <div style={{ marginTop: 16 }}>
          <Button variant="secondary" onClick={() => onNavigate("/admin/change-requests")}>
            Quay lại danh sách
          </Button>
        </div>
      </section>
    );
  }

  const item = res.data;
  const rows = buildComparisonRows(item);
  const reenabled = item.kind === "ROUTE" ? reenabledMethods(item.before, item.after) : [];
  const effLabel = formatDateVn(item.effective_from);

  async function onApprove() {
    setMsg(null);
    await run(async () => {
      try {
        await api.approveChangeRequest(item.id);
        setMsg({ tone: "ok", text: "Đã duyệt và áp dụng thay đổi." });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể duyệt yêu cầu.") });
      }
    });
  }

  async function onReject() {
    if (!rejectReason.trim()) {
      setMsg({ tone: "error", text: "Vui lòng nhập lý do từ chối." });
      return;
    }
    setMsg(null);
    await run(async () => {
      try {
        await api.rejectChangeRequest(item.id, rejectReason.trim());
        setMsg({ tone: "ok", text: "Đã từ chối yêu cầu thay đổi." });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể từ chối yêu cầu.") });
      }
    });
  }

  return (
    <section className="tb-page" aria-labelledby="aa3-title">
      <PageHeader
        id="aa3-title"
        title={summarizeChangeTitle(item)}
        subtitle={`${item.created_by_name || item.created_by} gửi ${item.created_at ? formatDayTime(item.created_at) : ""}, hiệu lực ${effLabel}`}
      >
        <Badge tone={item.status === "APPROVED" ? "tot" : item.status === "REJECTED" ? "xau" : "cho"}>
          {item.status === "PENDING"
            ? "Chờ duyệt"
            : item.status === "APPROVED"
              ? "Đã duyệt"
              : item.status === "REJECTED"
                ? "Từ chối"
                : item.status}
        </Badge>
        <Button variant="secondary" onClick={() => onNavigate("/admin/change-requests")}>
          Quay lại
        </Button>
      </PageHeader>

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      {reenabled.length > 0 && (item.status === "PENDING" || item.status === "DRAFT" || item.status === "APPROVED") ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone="error">
            {item.status === "APPROVED" ? "Yêu cầu này đã bật lại" : "Duyệt yêu cầu này sẽ bật lại"} cách xác nhận xuống
            đang bị tắt khẩn cấp: {reenabled.join(", ")}. Có hiệu lực ngay khi duyệt, không chờ ngày hiệu lực.
          </AlertBanner>
        </div>
      ) : null}

      {/* Khung so sánh cũ / mới theo AA3.webp */}
      <div
        style={{
          background: "var(--mau-xanh-dong-co)",
          color: "var(--mau-trang-nga)",
          border: "1.5px solid var(--mau-vang-dong)",
          borderRadius: 20,
          padding: 28,
          marginBottom: 24,
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.6fr 1fr 1fr 0.8fr",
            gap: 16,
            paddingBottom: 12,
            borderBottom: "1px solid var(--mau-vang-dong)",
            fontSize: 13,
            opacity: 0.85,
          }}
        >
          <span>Mục thay đổi</span>
          <span style={{ textAlign: "right" }}>Đang chạy</span>
          <span style={{ textAlign: "right" }}>Mới</span>
          <span style={{ textAlign: "right" }}>Chênh lệch</span>
        </div>
        {rows.map((row) => (
          <div
            key={row.label}
            style={{
              display: "grid",
              gridTemplateColumns: "1.6fr 1fr 1fr 0.8fr",
              gap: 16,
              padding: "18px 0",
              borderBottom: "1px solid var(--mau-xanh-xe-buyt)",
              alignItems: "center",
            }}
          >
            <strong style={{ fontSize: 18 }}>{row.label}</strong>
            <span className="tb-num" style={{ textAlign: "right", fontSize: 22, fontWeight: 700 }}>
              {row.before}
            </span>
            <span
              className="tb-num"
              style={{ textAlign: "right", fontSize: 24, fontWeight: 700, color: "var(--mau-vang-dong)" }}
            >
              {row.after}
            </span>
            <span className="tb-num" style={{ textAlign: "right", fontSize: 15, fontWeight: 600 }}>
              {row.diff}
            </span>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, marginBottom: 24 }}>
        <div>
          <h3 style={{ fontSize: 16, marginBottom: 6 }}>Ảnh hưởng</h3>
          {item.affected_routes && item.affected_routes.length > 0 ? (
            <p className="tb-muted">
              {item.affected_routes.length} tuyến:{" "}
              {item.affected_routes.map((r) => `Tuyến ${r.ref}`).join(", ")}.
            </p>
          ) : (
            <p className="tb-muted">
              {item.kind === "REFUND"
                ? "Hoàn tiền vào ví hành khách ngay khi duyệt (trừ vào nợ trước nếu có)."
                : item.kind === "COMPANY"
                  ? "Yêu cầu hồ sơ / hợp đồng / chuyển giao tuyến đơn vị vận tải."
                  : item.target_key.startsWith("fare_group:new:")
                    ? "Chưa có tuyến nào. Sau khi duyệt, chuyển tuyến sang nhóm này ở màn Tuyến."
                    : "Không ảnh hưởng tuyến hiện hành."}
            </p>
          )}
          {item.decision_no ? (
            <p className="tb-muted" style={{ marginTop: 8 }}>
              Số quyết định: <strong>{item.decision_no}</strong>
            </p>
          ) : null}
        </div>
        <div>
          <h3 style={{ fontSize: 16, marginBottom: 6 }}>Lý do của người soạn</h3>
          <p className="tb-muted">{item.reason}</p>
          {item.reject_reason ? (
            <p style={{ marginTop: 8, color: "var(--mau-tu-choi)" }}>
              Lý do từ chối: <strong>{item.reject_reason}</strong>
            </p>
          ) : null}
        </div>
      </div>

      {item.status === "PENDING" ? (
        <>
          <FormField id="aa3-reject-reason" label="Lý do nếu từ chối">
            <textarea
              id="aa3-reject-reason"
              className="tb-input"
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Bắt buộc nhập khi bấm Từ chối..."
            />
          </FormField>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 20 }}>
            <Button variant="secondary" disabled={busy} onClick={() => void onReject()}>
              Từ chối
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void onApprove()}>
              {item.kind === "REFUND" ? "Duyệt hoàn tiền" : `Duyệt, áp dụng từ ${effLabel}`}
            </Button>
          </div>
        </>
      ) : null}
    </section>
  );
}
