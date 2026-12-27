import React, { useCallback, useState } from "react";
import { ApiError, type ForceCloseRequest, type OpenAdminShift } from "@ticketbus/api-client";
import {
  AlertBanner,
  Button,
  FormField,
  LoadError,
  PageHeader,
  RadioCards,
  StateView,
} from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { setFlash } from "../features/flash";
import { formatClock } from "../features/format";
import { fetchAllPages } from "../features/list/pagedList";
import { useResource } from "../features/list/useResource";

export interface ForceCloseShiftPageProps {
  onNavigate: (path: string) => void;
}

const REASONS: Array<{ value: ForceCloseRequest["reason_code"]; title: string }> = [
  { value: "DEVICE_BROKEN", title: "Máy POS hỏng" },
  { value: "DEVICE_LOST", title: "Mất máy POS" },
  { value: "OTHER", title: "Lý do khác" },
];

function subtitleOf(s: OpenAdminShift): string {
  const parts = [
    `Ca ${formatClock(s.opened_at)}`,
    s.route ? `tuyến ${s.route.ref}` : null,
    s.vehicle_plate ? `xe ${s.vehicle_plate}` : null,
    `máy ${s.device_name}`,
  ].filter(Boolean);
  const seen = s.device_last_seen_at
    ? `Máy liên lạc lần cuối lúc ${formatClock(s.device_last_seen_at)}`
    : "Máy chưa liên lạc lần nào";
  return `${parts.join(", ")}. ${seen}`;
}

export function ForceCloseShiftPage({ onNavigate }: ForceCloseShiftPageProps) {
  const { api } = useAuth();
  const load = useCallback(
    () =>
      fetchAllPages((cursor) =>
        api.listAdminShifts({ status: "OPEN", limit: 100, cursor }),
      ) as Promise<OpenAdminShift[]>,
    [api],
  );
  const state = useResource(load);

  const [selectedId, setSelectedId] = useState("");
  const [reasonCode, setReasonCode] = useState<ForceCloseRequest["reason_code"] | "">("");
  const [note, setNote] = useState("");
  const [needRecentConfirm, setNeedRecentConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { busy, run } = useAsyncAction();

  if (state.loading) return <StateView kind="loading" />;
  if (state.error) return <LoadError error={state.error} onRetry={() => void state.reload()} />;

  const shifts = state.data ?? [];
  // Nhiều ca thì không chọn sẵn: đóng nhầm là thu hồi nhầm máy.
  const selected =
    shifts.length === 1 ? shifts[0] : (shifts.find((s) => s.id === selectedId) ?? null);

  const submit = (confirmRecent: boolean) => {
    if (!selected || !reasonCode) return;
    if (!note.trim()) {
      setErr("Bắt buộc ghi rõ lý do đóng ca cưỡng bức.");
      return;
    }
    return run(async () => {
      setErr(null);
      try {
        await api.forceCloseAdminShift(selected.id, {
          reason_code: reasonCode,
          note: note.trim(),
          confirm_recent_contact: confirmRecent,
        });
        setFlash(
          "/company/shifts",
          `Đã đóng ca cưỡng bức cho ${selected.user_name} (${selected.slip_code}). Máy ${selected.device_name} đã bị thu hồi.`,
        );
        onNavigate("/company/shifts");
      } catch (e) {
        if (e instanceof ApiError && e.problem.code === "DEVICE_RECENTLY_SEEN") {
          setNeedRecentConfirm(true);
          setErr(e.problem.detail);
        } else {
          setErr(errorText(e, "Không thể đóng ca cưỡng bức."));
        }
      }
    });
  };

  if (shifts.length === 0) {
    return (
      <section className="tb-page" aria-labelledby="fc-title">
        <PageHeader id="fc-title" title="Đóng ca cưỡng bức" />
        <AlertBanner tone="info">Hiện không có ca nào đang mở.</AlertBanner>
        <div className="tb-action-bar">
          <Button onClick={() => onNavigate("/company/shifts")}>Quay lại đối soát ca</Button>
        </div>
      </section>
    );
  }

  return (
    <section className="tb-page tb-page--force" aria-labelledby="fc-title">
      <PageHeader
        id="fc-title"
        title={selected ? `Đóng ca của ${selected.user_name}?` : "Đóng ca cưỡng bức"}
        subtitle={selected ? subtitleOf(selected) : "Chọn ca đang mở cần đóng cưỡng bức."}
      />

      {shifts.length > 1 ? (
        <FormField id="fc-shift" label="Chọn ca đang mở">
          <select
            id="fc-shift"
            className="tb-input"
            value={selected?.id ?? ""}
            onChange={(e) => {
              setSelectedId(e.target.value);
              setReasonCode("");
              setNote("");
              setNeedRecentConfirm(false);
              setErr(null);
            }}
          >
            <option value="" disabled>
              Chọn ca cần đóng
            </option>
            {shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.user_name} · {s.route ? `Tuyến ${s.route.ref}` : "—"} · {s.device_name} (
                {s.slip_code})
              </option>
            ))}
          </select>
        </FormField>
      ) : null}

      <RadioCards
        name="fc-reason"
        legend="Lý do, bắt buộc"
        value={reasonCode}
        onChange={setReasonCode}
        options={REASONS}
      />

      <FormField id="fc-note" label="Ghi rõ thêm">
        <input
          id="fc-note"
          className="tb-input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ví dụ: Máy rơi, màn hình không lên"
        />
      </FormField>

      <div className="tb-info-box">
        <h3>Sau khi đóng</h3>
        <p>
          Nhân viên mở được ca mới trên máy khác. Máy {selected?.device_name ?? "đang dùng"} bị thu
          hồi.
        </p>
        <p>Nhân viên vẫn nộp tiền như thường, ca luôn được Quản lý đơn vị xem lại.</p>
        <p>Máy cũ chạy lại được thì chỉ gửi nốt lượt còn chờ, tiền phải nộp được tính lại.</p>
      </div>

      {err ? <AlertBanner tone={needRecentConfirm ? "warn" : "error"}>{err}</AlertBanner> : null}

      <div className="tb-bottom tb-action-end">
        <Button
          size="lg"
          variant="secondary"
          className="tb-btn--w150"
          onClick={() => onNavigate("/company/shifts")}
        >
          Hủy
        </Button>
        <Button
          size="lg"
          className="tb-btn--w210"
          variant={needRecentConfirm ? "danger-solid" : "danger"}
          disabled={busy || !selected || !reasonCode || !note.trim()}
          onClick={() => void submit(needRecentConfirm)}
        >
          {busy
            ? "Đang đóng..."
            : needRecentConfirm
              ? "Xác nhận đóng ca cưỡng bức"
              : "Đóng ca cưỡng bức"}
        </Button>
      </div>
    </section>
  );
}
