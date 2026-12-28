import assert from "node:assert/strict";
import test from "node:test";
import { admin, code, L } from "./helpers";

/* eslint-disable @typescript-eslint/no-explicit-any */
test("concession applications expose full_name and phone_masked only to CENTER_CARE", async () => {
  const server = L.createMockServer();
  const opt = { mockServer: server } as any;
  const care = await admin("ql.khachhang", opt);
  const boss = await admin("admin1", opt);

  const careList = await care.listAdminConcessionApplications({ status: "SUBMITTED" });
  assert.ok(careList.items.length >= 1);
  assert.ok(careList.items[0].full_name);
  assert.ok(careList.items[0].phone_masked?.includes("*"));

  const careDetail = await care.getAdminConcessionApplication(careList.items[0].id);
  assert.equal(careDetail.full_name, careList.items[0].full_name);
  assert.equal(careDetail.phone_masked, careList.items[0].phone_masked);

  const adminList = await boss.listAdminConcessionApplications({ status: "SUBMITTED" });
  assert.ok(adminList.items.length >= 1);
  assert.equal("full_name" in adminList.items[0], false);
  assert.equal("phone_masked" in adminList.items[0], false);

  const adminDetail = await boss.getAdminConcessionApplication(adminList.items[0].id);
  assert.equal("full_name" in adminDetail, false);
  assert.equal("phone_masked" in adminDetail, false);
});

test("mock ops settings defaults and soft constraint checks match backend", async () => {
  const server = L.createMockServer();
  const opt = { mockServer: server } as any;
  const ops = await admin("ql.khaithac", opt);
  const mgr = await admin("ql.samco1", opt);

  const cfg = await ops.getOpsSettings();
  assert.equal(cfg.settings.MIN_REST_HOURS, "12");
  assert.equal(cfg.settings.MAX_WORK_HOURS_WEEK, "48");
  assert.equal(cfg.settings.MAX_DRIVING_CONTINUOUS_HOURS, "4");

  await assert.rejects(
    () => ops.updateOpsSettings({ MAX_DRIVING_CONTINUOUS_HOURS: "99" }),
    code("VALIDATION_ERROR"),
  );

  // Tìm một nhân viên xe của SaigonBus để kiểm nghỉ < 12h và > 48h/tuần
  const staffPage = await mgr.listAdminUsers({ status: "ACTIVE", limit: 100 });
  const crew = staffPage.items.find((u: any) => u.roles.some((r: any) => r.role === "CREW"));
  assert.ok(crew);

  // Dùng tuần xa trong tương lai để không đụng ca mock hôm nay
  const baseDay = new Date(Date.now() + 21 * 86400_000);
  const wd = (baseDay.getUTCDay() + 6) % 7;
  const mon = new Date(Date.UTC(baseDay.getUTCFullYear(), baseDay.getUTCMonth(), baseDay.getUTCDate() - wd));
  const isoDay = (offset: number) => new Date(mon.getTime() + offset * 86400_000).toISOString().slice(0, 10);

  await mgr.createAdminAssignment({
    user_id: crew.id,
    role: "CREW",
    duty: "ATTENDANT",
    pos_holder: true,
    route_id: "route-150",
    vehicle_plate: "51B-15001",
    start_at: `${isoDay(0)}T08:00:00+07:00`,
    end_at: `${isoDay(0)}T16:00:00+07:00`,
  });

  // Nghỉ 11h (< 12h) -> SOFT_CONSTRAINT_WARNING
  await assert.rejects(
    () =>
      mgr.createAdminAssignment({
        user_id: crew.id,
        role: "CREW",
        duty: "ATTENDANT",
        pos_holder: true,
        route_id: "route-150",
        vehicle_plate: "51B-15001",
        start_at: `${isoDay(1)}T03:00:00+07:00`,
        end_at: `${isoDay(1)}T11:00:00+07:00`,
      }),
    code("SOFT_CONSTRAINT_WARNING"),
  );

  // Thêm T3..T7 mỗi ngày 8h -> tổng 48h, CN thêm 2h -> 50/48h -> cảnh báo
  for (let d = 1; d <= 5; d += 1) {
    await mgr.createAdminAssignment({
      user_id: crew.id,
      role: "CREW",
      duty: "ATTENDANT",
      pos_holder: true,
      route_id: "route-150",
      vehicle_plate: "51B-15001",
      start_at: `${isoDay(d)}T06:00:00+07:00`,
      end_at: `${isoDay(d)}T14:00:00+07:00`,
    });
  }
  await assert.rejects(
    () =>
      mgr.createAdminAssignment({
        user_id: crew.id,
        role: "CREW",
        duty: "ATTENDANT",
        pos_holder: true,
        route_id: "route-150",
        vehicle_plate: "51B-15001",
        start_at: `${isoDay(6)}T06:00:00+07:00`,
        end_at: `${isoDay(6)}T08:00:00+07:00`,
      }),
    code("SOFT_CONSTRAINT_WARNING"),
  );
});
