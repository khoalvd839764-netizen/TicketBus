import type { AdminMe } from "@ticketbus/api-client";

export interface SessionState {
  me: AdminMe | null;
  confirmed: boolean;
  expired: boolean;
  lastUsername: string;
  /** Câu nhận diện ở màn hết phiên (AG11): đơn vị, người dùng, giờ vào. */
  lastHint: string | null;
  /** "HH:mm" lúc đăng nhập. */
  loginTime: string | null;
}

export const INITIAL_SESSION: SessionState = {
  me: null,
  confirmed: false,
  expired: false,
  lastUsername: "",
  lastHint: null,
  loginTime: null,
};

export type SessionAction =
  | { type: "attempt"; username: string }
  | { type: "signed-in"; me: AdminMe; time: string }
  | { type: "refreshed"; me: AdminMe }
  | { type: "confirm" }
  | { type: "expired" }
  | { type: "signed-out" };

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case "attempt":
      return { ...state, lastUsername: action.username };
    case "signed-in":
      return { ...state, me: action.me, loginTime: action.time, confirmed: false, expired: false };
    case "refreshed":
      return state.me ? { ...state, me: action.me } : state;
    case "confirm":
      return state.me ? { ...state, confirmed: true } : state;
    case "expired": {
      // Gọi lặp khi đã ra ngoài thì giữ nguyên câu nhận diện cũ.
      if (!state.me) return { ...state, expired: true };
      const who = [state.me.company?.name, state.me.session.full_name || state.lastUsername]
        .filter(Boolean)
        .join(", ");
      const hint = [who, state.loginTime ? `vào lúc ${state.loginTime}` : ""]
        .filter(Boolean)
        .join(", ");
      return { ...state, me: null, confirmed: false, expired: true, lastHint: hint || null };
    }
    case "signed-out":
      return { ...INITIAL_SESSION };
  }
}
