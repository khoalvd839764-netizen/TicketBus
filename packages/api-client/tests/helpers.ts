import { createApiClient, type ApiClientConfig } from "../src";
import * as lib from "../src";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Api = ReturnType<typeof createApiClient>;
export const L = lib as any;

export function mk(client: ApiClientConfig["client"], extra: Partial<ApiClientConfig> = {}): Api {
  return createApiClient({ baseUrl: "http://mock.local", mode: "mock", client, ...extra });
}

export async function adminLogin(api: Api, username: string): Promise<void> {
  const first = (await api.staffLogin("admin", username, "mat-khau")) as any;
  await api.staffLogin("admin", username, "mat-khau", first.dev_otp, first.challenge_id);
}

export async function admin(username: string, extra: Partial<ApiClientConfig> = {}): Promise<Api> {
  const api = mk("admin", extra);
  await adminLogin(api, username);
  return api;
}

export async function posProof(api: Api, key = "pub-pos-1") {
  const ch = await api.createPosDeviceChallenge(key);
  return { public_key: key, challenge_id: ch.challenge_id, signature: "sig" };
}

export async function pos(extra: Partial<ApiClientConfig> = {}, username = "soatve.08"): Promise<Api> {
  const api = mk("pos", extra);
  await api.posLogin({ username, password: "mat-khau", device: await posProof(api) });
  return api;
}

export async function passenger(extra: Partial<ApiClientConfig> = {}, phone = "0910000001"): Promise<Api> {
  const api = mk("passenger", extra);
  const otp = await api.requestPassengerOtp(phone);
  await api.verifyPassengerOtp(phone, otp.challenge_id, otp.dev_otp ?? "");
  return api;
}

let seq = 0;
export function scan(eventId: string, over: Record<string, unknown> = {}) {
  seq += 1;
  const base: Record<string, unknown> = {
    event_id: eventId,
    seq,
    shift_id: "shift-mock-001",
    trip_id: "trip-1",
    occurred_at: Date.now(),
    kind: "SCAN",
    tap: "ON",
    lat: null,
    lng: null,
    stop_seq: 1,
    stop_source: "GPS",
    mode: "ONLINE",
    pos_result: null,
    method: "QR",
    ...over,
  };
  if (base.method === "QR" && base.qr === undefined) base.qr = "mock-qr";
  return { payload: JSON.stringify(base), prev_hmac: null, hmac: "aG1hYw==" };
}

export async function scanOne(api: Api, eventId: string, over: Record<string, unknown> = {}) {
  const res = await api.syncPosEvents([scan(eventId, over)]);
  return res.acks[0].scan as any;
}

export const code = (expected: string) => (err: unknown) => (err as any)?.problem?.code === expected;
