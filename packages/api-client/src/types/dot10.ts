export interface StaffShiftItem {
  id: string;
  work_date: string;
  role: "CREW" | "CASHIER";
  duty: "DRIVER" | "ATTENDANT" | null;
  route_ref: string | null;
  route_name: string | null;
  vehicle_plate: string | null;
  counter_location: string | null;
  start_at: string;
  end_at: string;
  status: string;
}

export interface StaffTripItem {
  trip_id: string;
  assignment_id: string;
  work_date: string;
  route_ref: string | null;
  vehicle_plate: string;
  direction: "OUT" | "BACK";
  started_at: string;
  ended_at: string | null;
  auto_closed: boolean;
}

export interface StaffPayrollResponse {
  month: string;
  disclaimer: string;
  total_estimated_pay: number;
  items: Array<{
    assignment_id: string;
    work_date: string;
    role: "CREW" | "CASHIER";
    duty: string;
    unit: "TRIP" | "HOUR";
    rate: number;
    trips_count: number;
    hours: number;
    amount: number;
  }>;
}

export interface StaffAppAbsenceItem {
  id: string;
  from_date: string;
  to_date: string;
  kind: "ANNUAL" | "SICK" | "PERSONAL";
  reason: string;
  urgent: boolean;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "EXPIRED";
  reject_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface StaffTicketItem {
  id: string;
  kind: "DEVICE" | "SHIFT" | "OTHER";
  description: string;
  during_shift: boolean;
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
}
