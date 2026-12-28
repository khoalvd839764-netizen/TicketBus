import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ApiError, type ExitReaderTapResponse } from "@ticketbus/api-client";
import { unreadSmallCode } from "./aim";
import { buildExitEventPayload, type OfflineExitEvent } from "./exitReader";
import {
  authenticateReader,
  cardSubject,
  createReauth,
  exitErrorKind,
  handleExitTap,
  readExitQr,
  syncExitQueue,
  viewOf,
  type TapDeps,
} from "./exitReaderFlow";
import { currentService, isResting, locateStop, stopsOf, usableFix, vnDate } from "./exitReaderPlace";
import { ExitReaderStore } from "./exitReaderStore";
import { hmacSha256Hex } from "./hmac";
import { fakeExpoDatabase } from "./testDb";

const KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";
const KEY2 = "H/4dHBsaGRgXFhUUExIREA8ODQwLCgkIBwYFBAMCAQA=";
const NOW = Date.parse("2026-12-23T08:00:00Z");

async function makeStore(path = ":memory:", key = KEY) {
  const store = new ExitReaderStore(fakeExpoDatabase(path));
  await store.init();
  await store.applyAuth(key, null);
  return store;
}

let n = 0;
const event = (over: Partial<OfflineExitEvent> = {}): OfflineExitEvent => ({
  event_id: `0190a1b2-0000-7000-8000-${String(++n).padStart(12, "0")}`,
  method: "NFC",
  card_uid: `CARD-${n}`,
  stop_seq: 3,
  scanned_at: new Date(NOW).toISOString(),
  lat: 10.7,
  lng: 106.7,
  ...over,
});
const input = (over: Partial<OfflineExitEvent> = {}, subjectKey?: string, nowMs = NOW) => {
  const e = event(over);
  return { event: e, subjectKey: subjectKey ?? cardSubject(e.card_uid!), stopName: "Chợ Lớn", nowMs };
};
const green = (over: Partial<ExitReaderTapResponse> = {}): ExitReaderTapResponse => ({
  event_id: "x",
  result: "GREEN",
  message: "",
  mode: "ONLINE",
  refund_amount: 5000,
  stops_traveled: 2,
  ...over,
});
const deps = (store: ExitReaderStore, over: Partial<TapDeps> = {}) => {
  const log: string[] = [];
  const d: TapDeps = {
    store,
    online: true,
    send: async () => green(),
    showAfterMs: 30,
    onSuccess: () => log.push("ok"),
    onFailure: () => log.push("fail"),
    onAuthError: (k) => log.push(k),
    ...over,
  };
  return { d, log };
};

test("hai lượt quẹt sát nhau trên SQLite thật: số liền, chuỗi không đứt", async () => {
  const store = await makeStore();
  await Promise.all(Array.from({ length: 8 }, () => store.record(event(), `s${n}`, NOW)));
  const rows = await store.pending();
  assert.deepEqual(
    rows.map((r) => r.device_seq),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  rows.forEach((r, i) => {
    assert.equal(r.prev_hmac_hex, i ? rows[i - 1].hmac_hex : null);
    assert.equal(r.hmac_hex, hmacSha256Hex(KEY, r.prev_hmac_hex ?? null, buildExitEventPayload(r)));
  });
});

test("ghi và cập nhật chuỗi cùng một giao dịch: chèn lỗi thì số thứ tự không nhảy", async () => {
  const db = fakeExpoDatabase(":memory:");
  const store = new ExitReaderStore(db);
  await store.init();
  await store.applyAuth(KEY, null);
  const first = event();
  await store.record(first, "a", NOW);
  db.raw.exec("CREATE TRIGGER no_meta BEFORE UPDATE ON exit_reader_meta BEGIN SELECT RAISE(ABORT, 'x'); END;");
  await assert.rejects(store.record(event(), "b", NOW));
  db.raw.exec("DROP TRIGGER no_meta");
  assert.equal((await store.pending()).length, 1);
  const next = await store.record(event(), "b", NOW);
  assert.ok(!next.duplicate && next.event.device_seq === 2);
});

test("khóa đổi hoặc chuỗi server mới hơn: nối theo server, không lùi số, không ký bằng khóa cũ", async () => {
  const store = await makeStore();
  await store.record(event(), "a", NOW);
  await store.applyAuth(KEY2, null);
  const second = await store.record(event(), "b", NOW);
  assert.ok(!second.duplicate);
  if (second.duplicate) return;
  assert.equal(second.event.device_seq, 2);
  assert.equal(second.event.prev_hmac_hex, null);
  assert.equal(second.event.hmac_hex, hmacSha256Hex(KEY2, null, buildExitEventPayload(second.event)));
  await store.applyAuth(KEY2, { last_seq: 40, last_hmac_hex: "ab" });
  const third = await store.record(event(), "c", NOW);
  assert.ok(!third.duplicate && third.event.device_seq === 41 && third.event.prev_hmac_hex === "ab");
  // Server cũ hơn máy thì giữ chuỗi của máy
  await store.applyAuth(KEY2, { last_seq: 3, last_hmac_hex: "cd" });
  const fourth = await store.record(event(), "d", NOW);
  assert.ok(!fourth.duplicate && fourth.event.device_seq === 42);
});

test("chống quẹt lại 10 phút sống qua khởi động lại, tính cả lượt online thành công", async () => {
  const dir = mkdtempSync(join(tmpdir(), "exit-"));
  try {
    const path = join(dir, "r.db");
    const first = await handleExitTap(deps(await makeStore(path)).d, input({}, "khach"));
    await first.background;
    assert.equal(first.view.kind, "REFUND");
    const again = await handleExitTap(deps(await makeStore(path)).d, input({}, "khach", NOW + 9 * 60_000));
    assert.equal(again.view.kind, "YELLOW");
    const later = await handleExitTap(deps(await makeStore(path)).d, input({}, "khach", NOW + 11 * 60_000));
    await later.background;
    assert.equal(later.view.kind, "REFUND");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mạng chậm: quá mốc thì hiện kết quả của máy, yêu cầu vẫn chạy, cùng event_id được /sync lại", async () => {
  const store = await makeStore();
  let release: (r: ExitReaderTapResponse) => void = () => {};
  let sentId = "";
  let rowsAtSend = 0;
  const { d, log } = deps(store, {
    send: async (e) => {
      sentId = e.event_id;
      rowsAtSend = (await store.pending()).length;
      return new Promise<ExitReaderTapResponse>((r) => (release = r));
    },
  });
  const i = input();
  const out = await handleExitTap(d, i);
  assert.equal(out.view.kind, "LATER");
  assert.equal(rowsAtSend, 1, "phải ghi SQLite trước khi gửi");
  assert.equal(await store.pendingCount(), 1);
  release(green());
  await out.background;
  assert.deepEqual(log, ["fail"]);
  assert.equal(await store.pendingCount(), 0);
  const synced: string[] = [];
  await syncExitQueue(store, async (events) => {
    synced.push(...events.map((e) => e.event_id));
    return { processed: 1, results: events.map((e) => ({ event_id: e.event_id, status: "DUPLICATE", reject_code: null })) };
  });
  assert.deepEqual(synced, [sentId]);
  assert.equal((await store.pending()).length, 0);
});

test("mất mạng, 401 và máy bị thu hồi: vẫn giữ lượt; 401 không tính là mất mạng", async () => {
  const store = await makeStore();
  const fail = (status: number, code: string) => async () => {
    throw new ApiError({ type: "about:blank", title: code, status, detail: code, code });
  };
  const cases: Array<[number, string, string]> = [
    [0, "NETWORK_ERROR", "fail"],
    [503, "HTTP_ERROR", "fail"],
    [401, "TOKEN_EXPIRED", "auth"],
    [403, "DEVICE_REVOKED", "revoked"],
  ];
  for (const [status, code, expected] of cases) {
    const { d, log } = deps(store, { send: fail(status, code) });
    const out = await handleExitTap(d, input());
    await out.background;
    assert.equal(out.view.kind, "LATER");
    assert.deepEqual(log, [expected]);
  }
  assert.equal(await store.pendingCount(), 4);
  assert.equal(exitErrorKind(new ApiError({ type: "", title: "", status: 403, detail: "", code: "DEVICE_NOT_ACTIVE" })), "revoked");
  assert.equal(exitErrorKind(new ApiError({ type: "", title: "", status: 403, detail: "", code: "DEVICE_SUSPENDED" })), "suspended");
  assert.equal(
    exitErrorKind(
      new ApiError({
        type: "",
        title: "",
        status: 403,
        detail: "Đầu đọc cửa ra đang bị tạm khóa, liên hệ IT đơn vị.",
        code: "DEVICE_NOT_ACTIVE",
        device_status: "SUSPENDED",
      } as never),
    ),
    "suspended",
  );
  assert.equal(
    exitErrorKind(
      new ApiError({
        type: "",
        title: "",
        status: 403,
        detail: "Đầu đọc cửa ra đang bị tạm khóa, liên hệ IT đơn vị.",
        code: "DEVICE_REVOKED",
        device_status: "SUSPENDED",
      } as never),
    ),
    "suspended",
  );
  const { d, log } = deps(store, { send: fail(403, "DEVICE_SUSPENDED") });
  const out = await handleExitTap(d, input());
  await out.background;
  assert.equal(out.view.kind, "LATER");
  assert.deepEqual(log, ["suspended"]);
  assert.equal(await store.pendingCount(), 5);
});

test("không biết trạm thì không hứa hoàn và vẫn chống quẹt lặp offline (BUG-054)", async () => {
  const store = await makeStore();
  const offline = deps(store, { online: false }).d;
  const none = { stop_seq: null, lat: null, lng: null };
  assert.equal((await handleExitTap(offline, input(none, "k"))).view.kind, "NO_STOP");
  // BUG-054: vẫn ghi exit_reader_recent kể cả khi stop_seq=null để chống quẹt lặp offline
  assert.equal((await handleExitTap(offline, input({}, "k"))).view.kind, "YELLOW");
  assert.ok((await store.pending())[0].stop_seq === null);
  // Server trả Xám thì được forget và quẹt lại
  const gray = deps(store, { send: async () => green({ result: "GRAY", reason: "NO_BOARDING" }) }).d;
  const first = await handleExitTap(gray, input({}, "g"));
  await first.background;
  assert.equal(first.view.kind, "NO_BOARDING");
  assert.equal((await handleExitTap(offline, input({}, "g"))).view.kind, "LATER");
});

test("kết quả server: không bao giờ có Đỏ", () => {
  assert.equal(viewOf(green({ result: "GRAY", reason: "READER_OFF" }), null).kind, "NOT_NEEDED");
  assert.equal(viewOf(green({ result: "GRAY", reason: "NO_STOP" }), null).kind, "NO_STOP");
  assert.equal(viewOf(green({ mode: "PENDING" }), null).kind, "LATER");
  assert.deepEqual(viewOf(green({ stop_name: "Suối Tiên" }), "Khác"), { kind: "REFUND", amount: 5000, stopName: "Suối Tiên", stops: 2 });
});

test("đăng nhập đầu đọc ký đúng nonce của /exit-reader/challenge", async () => {
  const calls: unknown[] = [];
  await authenticateReader({
    api: {
      createExitReaderDeviceChallenge: async () => ({ challenge_id: "c-exit", nonce: "nonce-exit" }),
      exitReaderAuth: async (body) => {
        calls.push(body);
        return {} as never;
      },
    },
    publicKey: async () => "PUB",
    sign: async (nonce) => `ky(${nonce})`,
  });
  assert.deepEqual(calls, [{ public_key: "PUB", challenge_id: "c-exit", signature: "ky(nonce-exit)" }]);
});

test("đăng nhập lại có giãn cách và chỉ chạy một lượt", async () => {
  let now = 0;
  let runs = 0;
  let ok = false;
  const reauth = createReauth(
    async () => {
      runs += 1;
      if (!ok) throw new Error("x");
    },
    () => now,
  );
  await assert.rejects(reauth());
  assert.equal(await reauth(), false);
  now = 15_000;
  await assert.rejects(reauth());
  now = 30_000;
  assert.equal(await reauth(), false, "lần lỗi thứ hai chờ 30 giây");
  ok = true;
  assert.deepEqual(await Promise.all([reauth(true), reauth(true)]), [true, true]);
  assert.equal(runs, 3);
});

test("lịch: theo ca của giờ hiện tại, chiều theo chuyến, không dùng lịch ngày khác", () => {
  const item = (route: string, from: number, to: number, over = {}) => ({
    route_id: route,
    route_ref: route,
    route_name: route,
    direction: "OUT" as const,
    fare_mode: "STOP_COUNT" as const,
    exit_methods: ["READER"],
    vehicle_plate: "51B-1",
    reader_enabled: true,
    accept_until: null,
    start_at: new Date(NOW + from * 3600_000).toISOString(),
    end_at: new Date(NOW + to * 3600_000).toISOString(),
    running_trip_id: null,
    planned_trips: [],
    stops: [],
    ...over,
  });
  const schedule = { date: vnDate(NOW), server_time: "", server_keys: [], items: [item("08", -6, -2), item("150", -1, 4)] };
  assert.equal(currentService(schedule, NOW, NOW)?.item.route_ref, "150");
  assert.equal(currentService(schedule, NOW, NOW - 5 * 3600_000)?.item.route_ref, "08");
  assert.equal(currentService(schedule, NOW, NOW + 24 * 3600_000), null);

  const planned_trips = [
    { direction: "OUT" as const, departure_at: new Date(NOW - 3600_000).toISOString(), arrival_at: "" },
    { direction: "BACK" as const, departure_at: new Date(NOW + 600_000).toISOString(), arrival_at: "" },
  ];
  const run = { date: vnDate(NOW), server_time: "", server_keys: [], items: [item("1", -1, 4, { running_trip_id: "t", direction: "BACK", planned_trips })] };
  assert.equal(currentService(run, NOW, NOW)?.direction, "BACK");
  // Lịch cũ (mất mạng lâu): theo chuyến dự kiến đã tới giờ
  assert.equal(currentService(run, NOW - 3600_000, NOW)?.direction, "OUT");
  assert.equal(currentService(run, NOW - 3600_000, NOW + 900_000)?.direction, "BACK");
});

test("trạm: GPS xấu, cũ hoặc xa mọi trạm thì không xác định, không mặc định trạm đầu", () => {
  const stops = [1, 2, 3].map((seq) => ({ seq, name: `T${seq}`, lat: 10.7 + seq * 0.01, lng: 106.7 }));
  const fix = { lat: 10.73, lng: 106.7, accuracy_m: 10, at: NOW };
  assert.equal(locateStop(stops, fix, 0)?.stop.seq, 3);
  assert.equal(locateStop(stops, { ...fix, lat: 10.71 }, 2)?.stop.seq, 1, "chuyến mới thì tìm lại từ đầu");
  assert.equal(locateStop(stops, { ...fix, lat: 11 }, 0), null);
  assert.equal(usableFix({ ...fix, accuracy_m: 120 }, NOW), null);
  assert.equal(usableFix(fix, NOW + 60_000), null);
  assert.equal(usableFix({ ...fix, accuracy_m: null }, NOW), null);
  assert.deepEqual(stopsOf(null), []);
});

test("mã sai thì không đọc; mã chưa giải được và nhỏ thì nhắc đưa gần", () => {
  assert.equal(readExitQr("khong-phai-ma-ve", [], 0), null);
  const view = { width: 300, height: 300 };
  const image = { width: 300, height: 300 };
  const square = (size: number) => [
    { x: 100, y: 100 },
    { x: 100 + size, y: 100 },
    { x: 100 + size, y: 100 + size },
    { x: 100, y: 100 + size },
  ];
  assert.equal(unreadSmallCode([{ corners: square(50) }], image, view, true), true);
  assert.equal(unreadSmallCode([{ corners: square(200) }], image, view, true), false);
  assert.equal(unreadSmallCode([{ value: "a", corners: square(50) }], image, view, true), false);
  assert.equal(unreadSmallCode([], image, view, true), false);
});

test("tat dau doc giua ngay: con nhan quet toi moc accept_until roi moi nghi", () => {
  const now = Date.parse("2026-12-24T05:00:00Z");
  assert.equal(isResting({ reader_enabled: true, accept_until: null }, now), false);
  assert.equal(isResting({ reader_enabled: false, accept_until: "2026-12-24T07:00:00Z" }, now), false);
  assert.equal(isResting({ reader_enabled: false, accept_until: "2026-12-24T04:59:00Z" }, now), true);
  assert.equal(isResting({ reader_enabled: false, accept_until: null }, now), true);
});
