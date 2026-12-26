import type { PassengerHome, PassengerProfile, TopupOrder } from "../../types";
import { created, fail, iso, notFound, now, page, Reply, str, type Ctx, type Endpoint } from "../core";
import { getRouteDetail, getRouteRef, listRouteSummaries } from "../routes";
import { maskPhone, nextId, walletOf, type MockState } from "../state";
import { createOtp, verifyOtp } from "./auth";
import { mockConcession, mockManagedCards, unreadNotifications } from "./m2";

const MIN_TOPUP = 10000;
const PAX = ["PASSENGER"];

/** Nhận khóa công khai, trả nonce gắn với khóa đó. */
export function deviceChallenge(state: MockState, publicKey: unknown) {
  const key = str(publicKey);
  if (!key) fail(422, "VALIDATION_ERROR", "Thiếu public_key.");
  const challenge_id = nextId(state, "challenge");
  state.challenges.set(challenge_id, key);
  return { challenge_id, nonce: "bW9jay1ub25jZQ==", expires_in: 120 };
}

/** Bản giả lập không kiểm được chữ ký, chỉ kiểm nonce đúng khóa và dùng một lần. */
export function checkProof(state: MockState, proof: Record<string, unknown>): string {
  const key = str(proof.public_key);
  if (!key || !str(proof.signature) || state.challenges.get(str(proof.challenge_id)) !== key) {
    fail(400, "DEVICE_PROOF_INVALID", "Chứng minh thiết bị không hợp lệ.");
  }
  state.challenges.delete(str(proof.challenge_id));
  return key;
}

/** Cổng báo kết quả: chỉ thành công mới cộng tiền, nợ được trừ trước. */
export function settleTopup(state: MockState, orderId: string, status: "SUCCEEDED" | "FAILED") {
  const found = state.topups.get(orderId);
  if (!found) notFound("Lệnh nạp");
  const { order, userId } = found;
  if (order.status !== "PENDING") return order;
  order.status = status;
  order.settled_at = iso();
  if (status === "SUCCEEDED") {
    const wallet = walletOf(state, userId);
    const repay = Math.min(wallet.debt, order.amount);
    wallet.debt -= repay;
    wallet.balance += order.amount - repay;
    wallet.txs.unshift({ id: nextId(state, "tx"), type: "TOPUP", amount: order.amount, created_at: iso(), scan: null, gateway: order.gateway });
    if (repay > 0) {
      wallet.txs.unshift({ id: nextId(state, "tx"), type: "DEBT_REPAY", amount: -repay, created_at: iso(), scan: null, gateway: null });
      if (wallet.debt === 0) for (const t of wallet.trips) if (t.status === "DEBT") t.status = "DEBT_PAID";
    }
  }
  return order;
}

const managedCard = (cardId: string, userId: string) =>
  mockManagedCards.find((c) => c.id === cardId && c.managed_by_user_id === userId && c.status !== "RETURNED");

function home({ state, auth }: Ctx): PassengerHome {
  const wallet = walletOf(state, auth.user.id);
  const frequent = ["route-008", "route-150"].map(getRouteRef);
  const short = frequent.find((r) => getRouteDetail(r.id)!.listed_fare > wallet.balance);
  const debtTrip = wallet.trips.find((t) => t.status === "DEBT");
  const today = iso().slice(0, 10);
  return {
    full_name: auth.user.full_name,
    balance: wallet.balance,
    debt: wallet.debt
      ? { amount: wallet.debt, latest: debtTrip ? { scan_id: debtTrip.id, route: debtTrip.route, scanned_at: debtTrip.boarded_at } : null }
      : null,
    low_balance: short && !wallet.debt ? { route: short, required: getRouteDetail(short.id)!.listed_fare } : null,
    frequent_routes: frequent,
    today_spent: wallet.trips.filter((t) => t.boarded_at.startsWith(today)).reduce((n, t) => n + (t.fare_charged ?? 0), 0),
    // Đơn giản hóa: trần 3 lượt theo giá lượt cao nhất đã đi hôm nay
    daily_cap: 3 * Math.max(0, ...wallet.trips.filter((t) => t.boarded_at.startsWith(today)).map((t) => t.fare_charged ?? 0)) || null,
    concession_label: mockConcession(auth.user.id) ? "Học sinh, sinh viên" : null,
  };
}

export const passengerEndpoints: Endpoint[] = [
  { method: "GET", pattern: "/api/v1/passenger/public/routes", roles: [], handle: () => ({ items: listRouteSummaries(), next_cursor: null }) },
  { method: "GET", pattern: "/api/v1/passenger/public/routes/{route_id}", roles: [], handle: ({ params }) => getRouteDetail(params.route_id) ?? notFound("Tuyến") },
  {
    method: "GET",
    pattern: "/api/v1/passenger/me",
    roles: PAX,
    handle: ({ state, auth }): PassengerProfile => {
      const verified = auth.user.id !== "user-pax-noekyc";
      const device = state.passengerDevices.get(auth.user.id);
      return {
        user_id: auth.user.id,
        full_name: auth.user.full_name,
        phone_masked: maskPhone(auth.user.phone),
        ekyc_verified: verified,
        status: "ACTIVE",
        created_at: auth.user.created_at,
        birth_year: verified ? 2006 : null,
        device: device ? { name: "Điện thoại giả lập", enrolled_at: auth.user.created_at, last_used_at: iso() } : null,
        unread_notifications: unreadNotifications(),
        concession: mockConcession(auth.user.id),
        concession_rules: { student_percent: 50, elderly_min_age: 60, elderly_fare: 0 },
      };
    },
  },
  { method: "GET", pattern: "/api/v1/passenger/home", roles: PAX, handle: home },
  { method: "POST", pattern: "/api/v1/passenger/devices/challenge", roles: PAX, handle: ({ state, body }) => deviceChallenge(state, body.public_key) },
  { method: "POST", pattern: "/api/v1/passenger/devices/change-otp", roles: PAX, handle: ({ state, auth }) => createOtp(state, auth.user.phone, "CHANGE_DEVICE") },
  {
    method: "POST",
    pattern: "/api/v1/passenger/devices",
    roles: PAX,
    handle: ({ state, body, auth }) => {
      const key = checkProof(state, body);
      const current = state.passengerDevices.get(auth.user.id);
      if (current && current.public_key !== key) {
        const change = body.change as { challenge_id?: unknown; code?: unknown } | undefined;
        if (!change) fail(409, "DEVICE_CHANGE_REQUIRED", "Tài khoản đang dùng trên điện thoại khác.");
        verifyOtp(state, change.challenge_id, auth.user.phone, "CHANGE_DEVICE", change.code);
      }
      const device_id = current?.public_key === key ? current.device_id : nextId(state, "pax-dev");
      state.passengerDevices.set(auth.user.id, { device_id, public_key: key });
      return {
        device_id,
        certificate: "bW9jay1jZXJ0",
        certificate_expires_at: iso(now() + 365 * 24 * 3600_000),
        server_time: iso(),
        qr_refresh_seconds: 30,
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/topup/options",
    roles: PAX,
    handle: () => ({ min_amount: MIN_TOPUP, suggested_amounts: [20000, 50000, 100000, 200000], gateways: ["MOMO", "VNPAY"] }),
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/topup/orders",
    roles: PAX,
    handle: ({ state, body, headers, auth }) => {
      const idem = str(headers["idempotency-key"]);
      if (!idem) fail(400, "IDEMPOTENCY_KEY_REQUIRED", "Thiếu header Idempotency-Key.");
      // Có card_id: tiền vào ví chủ thẻ, khóa chống trùng tách khỏi lệnh nạp ví mình
      const card = body.card_id ? (managedCard(str(body.card_id), auth.user.id) ?? notFound("Thẻ NFC")) : null;
      const owner = card?.owner_user_id ?? auth.user.id;
      const scoped = `${auth.user.id}|${card ? owner : ""}|${idem}`;
      const signature = `${body.amount}|${body.gateway}`;
      const known = state.topupKeys.get(scoped);
      if (known) {
        if (known.body !== signature) fail(409, "IDEMPOTENCY_KEY_REUSED", "Mã chống gửi trùng đã dùng cho lệnh khác.");
        return new Reply(state.topups.get(known.orderId)!.order);
      }
      const amount = Number(body.amount);
      if (!Number.isInteger(amount) || amount < MIN_TOPUP) fail(400, "INVALID_AMOUNT", `Nạp ít nhất ${MIN_TOPUP}đ.`);
      if (body.gateway !== "MOMO" && body.gateway !== "VNPAY") fail(400, "INVALID_GATEWAY", "Cổng thanh toán không hỗ trợ.");
      const id = nextId(state, "ord");
      const order: TopupOrder = {
        id,
        code: `NT-${iso().slice(0, 10).replace(/-/g, "")}-${String(state.counter).padStart(4, "0")}`,
        amount,
        gateway: body.gateway,
        status: "PENDING",
        created_at: iso(),
        settled_at: null,
      };
      state.topups.set(id, { order, userId: owner, createdBy: auth.user.id });
      state.topupKeys.set(scoped, { orderId: id, body: signature });
      return created(order);
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/topup/orders/{order_id}",
    roles: PAX,
    handle: ({ state, params, auth }) => {
      const found = state.topups.get(params.order_id);
      const mine =
        found?.userId === auth.user.id ||
        (found?.createdBy === auth.user.id && mockManagedCards.some((c) => c.owner_user_id === found.userId && c.managed_by_user_id === auth.user.id));
      if (!found || !mine) notFound("Lệnh nạp");
      return state.topupOutcome === "HOLD" ? found.order : settleTopup(state, params.order_id, state.topupOutcome);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/topup/orders/{order_id}/confirm",
    roles: PAX,
    // Bản giả lập không mở cổng VIETQR nên không có lệnh nào xác nhận được, giống server thật
    handle: () => notFound("Lệnh nạp"),
  },
  { method: "GET", pattern: "/api/v1/passenger/wallet/transactions", roles: PAX, handle: ({ state, auth, query }) => page(walletOf(state, auth.user.id).txs, query) },
  { method: "GET", pattern: "/api/v1/passenger/trips", roles: PAX, handle: ({ state, auth, query }) => page(walletOf(state, auth.user.id).trips, query) },
  {
    method: "GET",
    pattern: "/api/v1/passenger/trips/{scan_id}",
    roles: PAX,
    handle: ({ state, auth, params }) => {
      const trip = walletOf(state, auth.user.id).trips.find((t) => t.id === params.scan_id) ?? notFound("Lượt đi");
      return {
        ...trip,
        direction: "OUT",
        vehicle_plate: "51B-123.45",
        fare_lines: [{ label: `Giá vé lượt tuyến ${trip.route.ref}`, amount: trip.fare_charged ?? 0 }],
      };
    },
  },
];
