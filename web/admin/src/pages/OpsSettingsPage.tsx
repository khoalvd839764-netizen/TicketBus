import React, { useCallback, useEffect, useState } from "react";
import { AlertBanner, Button, FormField, LoadError, PageHeader, StateView } from "../components";
import { useAuth } from "../features/auth/AuthContext";
import { useAsyncAction } from "../features/auth/useAsyncAction";
import { errorText } from "../features/errors";
import { useResource } from "../features/list/useResource";

interface SettingDef {
  key: string;
  label: string;
  unit: string;
  help: string;
  min: number;
  max: number;
}

const OPS_SETTING_DEFS: SettingDef[] = [
  {
    key: "MAX_WORK_HOURS_DAY",
    label: "Giờ làm tối đa mỗi ngày",
    unit: "giờ / ngày",
    help: "Quản lý đơn vị xếp ca vượt quá mức này cho một nhân viên trong cùng ngày sẽ bị cảnh báo ràng buộc mềm.",
    min: 1,
    max: 24,
  },
  {
    key: "MAX_WORK_HOURS_WEEK",
    label: "Giờ làm tối đa mỗi tuần",
    unit: "giờ / tuần",
    help: "Tổng giờ làm từ thứ Hai đến Chủ nhật (giờ Việt Nam). Vượt mức sẽ cảnh báo mềm và bắt buộc ghi lý do khi lưu.",
    min: 1,
    max: 168,
  },
  {
    key: "MIN_REST_HOURS",
    label: "Thời gian nghỉ tối thiểu giữa hai ca",
    unit: "giờ",
    help: "Khoảng nghỉ tối thiểu giữa lúc kết thúc ca trước và bắt đầu ca kế tiếp của cùng nhân viên (mặc định 12 giờ).",
    min: 0,
    max: 24,
  },
  {
    key: "MAX_DRIVING_CONTINUOUS_HOURS",
    label: "Giờ lái xe liên tục tối đa (tài xế)",
    unit: "giờ liên tục",
    help: "Chỉ xét cho tài xế dựa trên chuyến dự kiến của ca. Hai chuyến cách nhau dưới 15 phút tính là lái liên tục.",
    min: 1,
    max: 12,
  },
  {
    key: "LEAVE_NOTICE_HOURS",
    label: "Hạn báo xin nghỉ trước giờ vào ca",
    unit: "giờ",
    help: "Đơn xin nghỉ gửi muộn hơn mốc này so với giờ bắt đầu ca đầu tiên bị ảnh hưởng sẽ đánh dấu gấp.",
    min: 1,
    max: 168,
  },
  {
    key: "TRIP_MATCH_MINUTES",
    label: "Độ lệch ghép chuyến thực tế với lịch chạy",
    unit: "phút",
    help: "Chuyến thực tế bắt đầu lệch tối đa bấy nhiêu phút so với chuyến dự kiến sẽ được ghép; quá mốc tính là bỏ chuyến hoặc ngoài lịch.",
    min: 5,
    max: 120,
  },
];

export function OpsSettingsPage() {
  const { api } = useAuth();
  const { busy, run } = useAsyncAction();
  const res = useResource<{ settings: Record<string, string> }>(
    useCallback(() => api.getOpsSettings(), [api]),
  );
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (res.data?.settings) {
      setDraft({ ...res.data.settings });
    }
  }, [res.data]);

  if (res.loading && !res.data) return <StateView kind="loading" />;
  if (res.error) return <LoadError error={res.error} onRetry={() => void res.reload()} />;

  const orig = res.data?.settings ?? {};
  const changed = OPS_SETTING_DEFS.some((d) => (draft[d.key] ?? "") !== (orig[d.key] ?? ""));

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const payload: Record<string, string> = {};
    for (const def of OPS_SETTING_DEFS) {
      const val = Number(draft[def.key]);
      if (!Number.isInteger(val) || val < def.min || val > def.max) {
        setMsg({
          tone: "error",
          text: `${def.label} phải là số nguyên từ ${def.min} đến ${def.max} ${def.unit}.`,
        });
        return;
      }
      payload[def.key] = String(val);
    }
    await run(async () => {
      try {
        await api.updateOpsSettings(payload);
        setMsg({ tone: "ok", text: "Đã lưu ngưỡng phân ca và vận hành." });
        await res.reload();
      } catch (err) {
        setMsg({ tone: "error", text: errorText(err, "Không thể lưu ngưỡng vận hành.") });
      }
    });
  }

  return (
    <section className="tb-page" aria-labelledby="ops-settings-title">
      <PageHeader
        id="ops-settings-title"
        title="Ngưỡng phân ca"
        subtitle="Cấu hình ngưỡng ràng buộc phân ca, báo nghỉ và ghép chuyến theo lịch chạy toàn hệ thống"
      />

      {msg ? (
        <div style={{ marginBottom: 16 }}>
          <AlertBanner tone={msg.tone === "ok" ? "ok" : "error"}>{msg.text}</AlertBanner>
        </div>
      ) : null}

      <form className="tb-card" style={{ padding: 20, display: "grid", gap: 16 }} onSubmit={(e) => void onSave(e)}>
        {OPS_SETTING_DEFS.map((def) => (
          <div key={def.key} style={{ borderBottom: "1px solid var(--mau-duong-ke)", paddingBottom: 14 }}>
            <FormField id={`ops-${def.key}`} label={`${def.label} (${def.unit})`}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <input
                  id={`ops-${def.key}`}
                  type="number"
                  min={def.min}
                  max={def.max}
                  className="tb-input"
                  style={{ maxWidth: 160 }}
                  value={draft[def.key] ?? ""}
                  onChange={(e) => setDraft((prev) => ({ ...prev, [def.key]: e.target.value }))}
                />
                <span className="tb-muted">{def.unit}</span>
              </div>
            </FormField>
            <p className="tb-muted" style={{ margin: "6px 0 0", fontSize: 13 }}>
              {def.help}
            </p>
          </div>
        ))}
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button type="submit" variant="primary" disabled={busy || !changed}>
            {busy ? "Đang lưu..." : "Lưu thay đổi"}
          </Button>
        </div>
      </form>
    </section>
  );
}
