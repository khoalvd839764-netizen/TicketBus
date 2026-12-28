export interface ResendActivationResponse {
  status: "sent";
  expires_in: number;
  resend_after: number;
}

export interface UpdatePassengerMeRequest {
  full_name: string;
}

export type ChangePasswordClient = "staff" | "admin" | "pos" | "counter";

export interface ChangePasswordRequest {
  old_password: string;
  new_password: string;
}

export interface ChangePasswordResponse {
  status: "ok";
  revoked_sessions: number;
  relogin_required: boolean;
}

export interface StaffExcludedHandoverTrip {
  trip_id: string;
  assignment_id: string;
  work_date: string;
  route_ref: string | null;
  vehicle_plate: string;
  direction: "OUT" | "BACK";
  started_at: string;
  ended_at: string | null;
  reason: "STARTED_BEFORE_SHIFT";
}
