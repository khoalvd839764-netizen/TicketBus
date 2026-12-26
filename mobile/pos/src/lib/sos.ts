import type { Incident, IncidentKind, RaiseIncidentRequest, UpdateIncidentRequest } from "@ticketbus/api-client";

/**
 * Trạng thái một báo động SOS trên máy (docs/04-functions/sos-incident.md).
 * Chỉ ghi là "đã gửi" khi server đã trả lời; chưa gửi được thì giữ lại và thử tiếp.
 */
export interface SosState {
  request: RaiseIncidentRequest;
  /** Loại và cờ bấm nhầm người dùng đã chọn, gửi bù khi có mạng. */
  kind: IncidentKind;
  falseAlarm: boolean;
  phase: "sending" | "unsent" | "sent" | "rejected";
  /** Bản server trả gần nhất. */
  incident: Incident | null;
  error: string | null;
}

export interface SosApi {
  raisePosIncident(body: RaiseIncidentRequest): Promise<Incident>;
  updatePosIncident(id: string, body: UpdateIncidentRequest): Promise<Incident>;
  getPosIncident(id: string): Promise<Incident>;
}

export interface SosDeps {
  api: SosApi;
  load: () => Promise<SosState | null>;
  save: (state: SosState | null) => Promise<void>;
  onChange: (state: SosState | null) => void;
  /** Lỗi do server từ chối (không phải mất mạng): trả câu để hiện, không thử lại nữa. */
  refusal: (err: unknown) => string | null;
}

export function createSos({ api, load, save, onChange, refusal }: SosDeps) {
  let state: SosState | null = null;
  let running: Promise<void> | null = null;

  const set = (next: SosState | null) => {
    state = next;
    onChange(next);
    // Ghi kho hỏng không được làm hỏng việc gửi
    void save(next).catch(() => undefined);
  };

  /** Áp kết quả cho đúng báo động đang giữ; người dùng có thể đã đóng nó trong lúc chờ. */
  const patch = (id: string, change: Partial<SosState>) => {
    if (state?.request.id === id) set({ ...state, ...change });
  };

  async function step() {
    const now = state;
    if (!now || now.phase === "rejected" || now.incident?.status === "RESOLVED") return;
    const { id } = now.request;
    try {
      let incident = now.incident ?? (await api.raisePosIncident({ ...now.request, kind: now.kind }));
      patch(id, { phase: "sent", incident, error: null });
      const want = state?.request.id === id ? state : now;
      if (incident.status !== "RESOLVED" && (incident.kind !== want.kind || incident.false_alarm !== want.falseAlarm)) {
        incident = await api.updatePosIncident(id, { kind: want.kind, false_alarm: want.falseAlarm });
      } else if (now.incident) {
        incident = await api.getPosIncident(id);
      }
      patch(id, { phase: "sent", incident, error: null });
    } catch (err) {
      const refused = refusal(err);
      if (now.incident) return; // đã gửi được rồi thì giữ trạng thái cũ, lát hỏi lại
      patch(id, refused ? { phase: "rejected", error: refused } : { phase: "unsent" });
    }
  }

  /** Gửi hoặc hỏi lại; lệnh gọi chồng nhau dùng chung một lượt. */
  const tick = (): Promise<void> => {
    running ??= step().finally(() => {
      running = null;
    });
    return running;
  };

  /** Có người vừa đổi lựa chọn trong lúc đang gửi thì chạy thêm một lượt. */
  const flush = async () => {
    await running;
    await tick();
  };

  return {
    tick,
    get state() {
      return state;
    },
    async restore() {
      const saved = await load();
      if (saved && !state) set(saved.phase === "sending" ? { ...saved, phase: "unsent" } : saved);
    },
    /** Đang có báo động chưa đóng thì không tạo thêm. */
    raise(request: RaiseIncidentRequest): Promise<void> {
      if (state && state.phase !== "rejected" && state.incident?.status !== "RESOLVED") return tick();
      set({ request, kind: request.kind ?? "UNSPECIFIED", falseAlarm: false, phase: "sending", incident: null, error: null });
      return flush();
    },
    choose(change: { kind?: IncidentKind; falseAlarm?: boolean }): Promise<void> {
      if (!state) return Promise.resolve();
      set({ ...state, ...change });
      return flush();
    },
    clear() {
      set(null);
    },
  };
}
