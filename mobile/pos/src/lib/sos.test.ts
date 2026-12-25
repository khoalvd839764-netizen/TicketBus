import assert from "node:assert/strict";
import { test } from "node:test";
import type { Incident } from "@ticketbus/api-client";
import { createSos, type SosState } from "./sos";

const request = { id: "a", shift_id: "s", pressed_at: "2026-12-24T10:00:00Z" };
const incident = (over: Partial<Incident>): Incident => ({
  id: "a", kind: "UNSPECIFIED", status: "NEW", false_alarm: false, pressed_at: request.pressed_at, received_at: request.pressed_at,
  route_ref: "08", vehicle_plate: null, user_name: null, lat: null, lng: null, acked_at: null, acked_by_name: null,
  resolved_at: null, resolution_note: null, resolved_by_name: null, company_name: "SAMCO", escalated: false, ...over,
});

function rig() {
  const server = { online: true, row: null as Incident | null, raises: 0 };
  let saved: SosState | null = null;
  const net = () => {
    if (!server.online) throw new Error("offline");
  };
  const sos = createSos({
    api: {
      async raisePosIncident(body) {
        net();
        server.raises++;
        server.row ??= incident({ kind: body.kind });
        return server.row;
      },
      async updatePosIncident(_, body) {
        net();
        return (server.row = { ...server.row!, ...body });
      },
      async getPosIncident() {
        net();
        return server.row!;
      },
    },
    load: async () => saved,
    save: async (s) => void (saved = s),
    onChange: () => undefined,
    refusal: (err) => ((err as Error).message === "offline" ? null : "từ chối"),
  });
  return { sos, server };
}

test("mất mạng thì không báo đã gửi, có mạng lại gửi đúng một bản kèm loại đã chọn", async () => {
  const { sos, server } = rig();
  server.online = false;
  await sos.raise(request);
  assert.equal(sos.state?.phase, "unsent");
  await sos.choose({ kind: "MEDICAL" });
  await sos.raise({ ...request, id: "b" }); // đang mở thì không tạo thêm
  server.online = true;
  await sos.tick();
  assert.equal(sos.state?.phase, "sent");
  assert.equal(sos.state?.request.id, "a");
  assert.equal(server.row?.kind, "MEDICAL");
  assert.equal(server.raises, 1);
});

test("quản lý nhận thì máy thấy; mất mạng sau đó vẫn giữ trạng thái đã gửi", async () => {
  const { sos, server } = rig();
  await sos.raise(request);
  server.row = { ...server.row!, status: "ACKNOWLEDGED", acked_by_name: "An" };
  await sos.tick();
  assert.equal(sos.state?.incident?.acked_by_name, "An");
  server.online = false;
  await sos.tick();
  assert.equal(sos.state?.phase, "sent");
});

test("bấm nhầm chỉ gắn cờ", async () => {
  const { sos, server } = rig();
  await sos.raise(request);
  await sos.choose({ falseAlarm: true });
  assert.equal(server.row?.false_alarm, true);
  assert.equal(server.row?.status, "NEW");
});
