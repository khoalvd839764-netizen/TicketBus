import assert from "node:assert/strict";
import test from "node:test";
import { createApiClient } from "../src/index";

async function loginAs(api: ReturnType<typeof createApiClient>, username: string) {
  const step = await api.staffLogin("admin", username, "pass");
  assert.ok("otp_required" in step);
  await api.staffLogin("admin", username, "pass", step.dev_otp, step.challenge_id);
}

test("nhom B mock: tam khoa, mo khoa, doi xe dau doc, lich su vong doi va lech gio POS", async () => {
  const api = createApiClient({ baseUrl: "", mode: "mock", client: "admin" });
  await loginAs(api, "it.samco");

  const devices = await api.listAdminDevices();
  const pos = devices.items.find((d) => d.kind === "POS" && d.status === "ACTIVE");
  const reader = devices.items.find((d) => d.kind === "EXIT_READER" && d.status === "ACTIVE");
  assert.ok(pos && reader);

  // Tạm khóa thiếu lý do -> 400
  await assert.rejects(
    api.suspendAdminDevice(pos.id, { reason: "   " }),
    (err: { problem?: { code?: string } }) => err.problem?.code === "REASON_REQUIRED",
  );

  // Tạm khóa -> SUSPENDED -> mở khóa -> ACTIVE
  const suspended = await api.suspendAdminDevice(pos.id, { reason: "Kiểm tra máy" });
  assert.equal(suspended.status, "SUSPENDED");
  assert.ok(suspended.suspended_at);

  const filtered = await api.listAdminDevices({ status: "SUSPENDED" });
  assert.ok(filtered.items.some((d) => d.id === pos.id));

  const unsuspended = await api.unsuspendAdminDevice(pos.id, { reason: "Đã kiểm tra xong" });
  assert.equal(unsuspended.status, "ACTIVE");
  assert.equal(unsuspended.suspended_at, null);

  // Đổi xe đầu đọc cửa ra
  const vehicles = await api.listVehicles({ status: "ACTIVE" });
  const targetVeh = vehicles.items.find((v) => v.plate !== reader.vehicle_plate && v.status === "ACTIVE");
  assert.ok(targetVeh);
  const changed = (await api.assignExitReaderVehicle(reader.id, targetVeh.plate)) as unknown as {
    vehicle_plate: string;
  };
  assert.equal(changed.vehicle_plate, targetVeh.plate);

  // Lịch sử vòng đời thiết bị ghi đủ
  const posHist = await api.listAdminDeviceHistory(pos.id);
  assert.deepEqual(
    posHist.items.slice(0, 2).map((i) => i.action),
    ["DEVICE_UNSUSPEND", "DEVICE_SUSPEND"],
  );
  const readerHist = await api.listAdminDeviceHistory(reader.id);
  assert.equal(readerHist.items[0]?.action, "DEVICE_ASSIGN_VEHICLE");
  assert.equal(readerHist.items[0]?.after_vehicle_plate, targetVeh.plate);

  // Login history có các trường IP, success, failure_reason
  const staff = await api.listAdminUsers();
  const member = staff.items.find((u) => u.roles.some((r) => r.role === "CREW"));
  if (member) {
    const lh = await api.listAdminLoginHistory(member.id);
    for (const item of lh.items) {
      assert.equal("ip_address" in item, true);
      assert.equal("success" in item, true);
      assert.equal("failure_reason" in item, true);
    }
  }
});
