import type { AdminDevice, DeviceLifecycleEvent } from "../../types";
import { fail, iso, notFound, now, page, str, type Ctx, type Endpoint } from "../core";
import { appendUnitAudit, nextId, type MockDevice } from "../state";
import { mockVehicles } from "./dot8";

const MANAGERS = ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE"];
const CLOCK_SKEW_WARN_MS = 5 * 60 * 1000;

function inScope(ctx: Ctx, companyId: string): boolean {
  return ctx.auth.has("MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE") || ctx.auth.user.company_id === companyId;
}

function findDevice(ctx: Ctx): MockDevice {
  return (
    ctx.state.devices.find((d) => d.id === ctx.params.device_id && inScope(ctx, d.company_id)) ??
    notFound("Thiết bị")
  );
}

function requireReason(value: unknown): string {
  const s = str(value).trim();
  if (!s) fail(400, "REASON_REQUIRED", "Vui lòng nhập lý do.");
  return s;
}

function serializeDevice(ctx: Ctx, { company_id: _company, ...d }: MockDevice): AdminDevice {
  const clockOffset = d.clock_offset_ms ?? null;
  const plate = d.vehicle_plate ?? (d.kind === "EXIT_READER" ? d.attached_to : null);
  return {
    ...d,
    vehicle_plate: plate,
    attached_to: d.kind === "EXIT_READER" && plate ? plate : d.attached_to,
    server_blacklist_version: ctx.state.blacklist.version,
    clock_offset_ms: clockOffset,
    clock_skew_warning: clockOffset !== null && Math.abs(clockOffset) > CLOCK_SKEW_WARN_MS,
  };
}

const lifecycleLogs = new WeakMap<object, DeviceLifecycleEvent[]>();

function getHistoryStore(state: object): DeviceLifecycleEvent[] {
  let list = lifecycleLogs.get(state);
  if (!list) {
    list = [];
    lifecycleLogs.set(state, list);
  }
  return list;
}

export function appendDeviceLifecycle(
  state: object,
  event: Omit<DeviceLifecycleEvent, "id" | "at"> & { device_id: string; at?: string },
) {
  const store = getHistoryStore(state);
  const { device_id, ...rest } = event;
  store.unshift({
    id: `dl-${device_id}-${store.length + 1}-${now()}`,
    at: event.at ?? iso(),
    ...rest,
    reference: device_id,
  });
}

export const qaDeviceEndpoints: Endpoint[] = [
  {
    method: "GET",
    pattern: "/api/v1/admin/devices/{device_id}",
    roles: ["IT", ...MANAGERS],
    handle: (ctx) => serializeDevice(ctx, findDevice(ctx)),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/devices/{device_id}/history",
    roles: ["IT", ...MANAGERS],
    handle: (ctx) => {
      const d = findDevice(ctx);
      const custom = getHistoryStore(ctx.state)
        .filter((e) => e.reference === d.id)
        .map((e) => ({ ...e, reference: null }));
      const base: DeviceLifecycleEvent[] = [
        {
          id: `seed-${d.id}-enroll`,
          at: d.enrolled_at,
          action: "DEVICE_ENROLL_PENDING",
          actor_name: d.last_user_name ?? "Hệ thống",
          before_status: null,
          after_status: "PENDING",
          before_vehicle_plate: null,
          after_vehicle_plate: null,
          reason: null,
          reference: null,
        },
      ];
      if (d.status !== "PENDING") {
        base.unshift({
          id: `seed-${d.id}-approve`,
          at: d.approved_at ?? d.enrolled_at,
          action: d.approved_in_emergency ? "DEVICE_APPROVE_EMERGENCY" : "DEVICE_APPROVE",
          actor_name: d.approved_by_name ?? "IT đơn vị",
          before_status: "PENDING",
          after_status: "ACTIVE",
          before_vehicle_plate: null,
          after_vehicle_plate: d.vehicle_plate ?? (d.kind === "EXIT_READER" ? d.attached_to : null),
          reason: d.approved_in_emergency ? d.decision_note : null,
          reference: null,
        });
      }
      return page([...custom, ...base], ctx.query);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/devices/{device_id}/suspend",
    roles: ["IT"],
    handle: (ctx) => {
      const d = findDevice(ctx);
      const reason = requireReason(ctx.body.reason);
      if (d.status !== "ACTIVE") {
        fail(409, "DEVICE_NOT_ACTIVE", "Chỉ tạm khóa được thiết bị đang ở trạng thái hoạt động.");
      }
      d.status = "SUSPENDED";
      d.suspended_at = iso();
      d.decision_note = reason;
      appendDeviceLifecycle(ctx.state, {
        device_id: d.id,
        action: "DEVICE_SUSPEND",
        actor_name: ctx.auth.user.full_name,
        before_status: "ACTIVE",
        after_status: "SUSPENDED",
        before_vehicle_plate: null,
        after_vehicle_plate: null,
        reason,
        reference: null,
      });
      appendUnitAudit(ctx.state, {
        company_id: d.company_id,
        action: "DEVICE_SUSPEND",
        entity: "devices",
        actor_name: ctx.auth.user.full_name,
        target_name: d.name ?? d.pairing_code,
        reason,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
      return serializeDevice(ctx, d);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/devices/{device_id}/unsuspend",
    roles: ["IT"],
    handle: (ctx) => {
      const d = findDevice(ctx);
      const reason = requireReason(ctx.body.reason);
      if (d.status !== "SUSPENDED") {
        fail(409, "DEVICE_NOT_SUSPENDED", "Chỉ mở khóa được thiết bị đang bị tạm khóa.");
      }
      const plate = d.vehicle_plate ?? (d.kind === "EXIT_READER" ? d.attached_to : null);
      if (
        d.kind === "EXIT_READER" &&
        plate &&
        ctx.state.devices.some(
          (other) =>
            other.id !== d.id &&
            other.kind === "EXIT_READER" &&
            other.status === "ACTIVE" &&
            (other.vehicle_plate ?? other.attached_to) === plate,
        )
      ) {
        fail(409, "VEHICLE_HAS_EXIT_READER", `Xe ${plate} đã có đầu đọc cửa ra khác đang hoạt động.`);
      }
      d.status = "ACTIVE";
      d.suspended_at = null;
      d.decision_note = reason;
      appendDeviceLifecycle(ctx.state, {
        device_id: d.id,
        action: "DEVICE_UNSUSPEND",
        actor_name: ctx.auth.user.full_name,
        before_status: "SUSPENDED",
        after_status: "ACTIVE",
        before_vehicle_plate: null,
        after_vehicle_plate: null,
        reason,
        reference: null,
      });
      appendUnitAudit(ctx.state, {
        company_id: d.company_id,
        action: "DEVICE_UNSUSPEND",
        entity: "devices",
        actor_name: ctx.auth.user.full_name,
        target_name: d.name ?? d.pairing_code,
        reason,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
      return serializeDevice(ctx, d);
    },
  },
  {
    method: "PUT",
    pattern: "/api/v1/admin/devices/{device_id}/assign-vehicle",
    roles: ["IT"],
    handle: (ctx) => {
      const d = findDevice(ctx);
      if (d.kind !== "EXIT_READER") {
        fail(422, "INVALID_DEVICE_KIND", "Chỉ gắn biển số xe cho thiết bị loại EXIT_READER.");
      }
      if (d.status === "REVOKED") {
        fail(409, "DEVICE_ALREADY_REVOKED", "Không thể đổi xe cho đầu đọc đã thu hồi.");
      }
      const plate = str(ctx.body.vehicle_plate).trim().toUpperCase();
      if (!plate) fail(422, "VALIDATION_ERROR", "Thiếu biển số xe.");
      const vehicle = mockVehicles.find(
        (v) => v.company_id === ctx.auth.user.company_id && v.plate.toUpperCase() === plate,
      );
      if (!vehicle) fail(404, "VEHICLE_NOT_FOUND", `Biển số ${plate} không thuộc danh sách xe của đơn vị.`);
      if (vehicle.status !== "ACTIVE") {
        fail(409, "VEHICLE_INACTIVE", `Xe ${plate} đang ngừng hoạt động, không thể gắn đầu đọc.`);
      }
      const prevPlate = d.vehicle_plate ?? d.attached_to ?? null;
      if (prevPlate === plate) {
        return { device_id: d.id, vehicle_plate: plate, status: d.status };
      }
      const conflict = ctx.state.devices.find(
        (other) =>
          other.id !== d.id &&
          other.kind === "EXIT_READER" &&
          other.status === "ACTIVE" &&
          (other.vehicle_plate ?? other.attached_to) === plate,
      );
      if (conflict) {
        fail(409, "VEHICLE_HAS_EXIT_READER", `Xe ${plate} đã có một đầu đọc cửa ra đang hoạt động.`);
      }
      d.vehicle_plate = plate;
      d.attached_to = plate;
      appendDeviceLifecycle(ctx.state, {
        device_id: d.id,
        action: "DEVICE_ASSIGN_VEHICLE",
        actor_name: ctx.auth.user.full_name,
        before_status: null,
        after_status: null,
        before_vehicle_plate: prevPlate,
        after_vehicle_plate: plate,
        reason: null,
        reference: nextId(ctx.state, "ref"),
      });
      appendUnitAudit(ctx.state, {
        company_id: d.company_id,
        action: "DEVICE_ASSIGN_VEHICLE",
        entity: "devices",
        actor_name: ctx.auth.user.full_name,
        target_name: d.name ?? d.pairing_code,
        reason: null,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
      return { device_id: d.id, vehicle_plate: plate, status: d.status };
    },
  },
];
