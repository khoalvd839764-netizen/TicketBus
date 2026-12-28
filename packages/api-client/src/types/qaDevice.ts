import type { DeviceStatus } from "./common";

export interface DeviceLifecycleEvent {
  id: string;
  at: string;
  action: string;
  actor_name: string | null;
  before_status: DeviceStatus | null;
  after_status: DeviceStatus | null;
  before_vehicle_plate: string | null;
  after_vehicle_plate: string | null;
  reason: string | null;
  reference: string | null;
}

export interface AssignExitReaderVehicleResponse {
  device_id: string;
  vehicle_plate: string;
  status: DeviceStatus;
}
