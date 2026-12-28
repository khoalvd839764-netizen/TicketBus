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
  /** DRAFT | PUBLISHED | OPEN | DONE | NEEDS_REPLACEMENT | CANCELLED */
  status: string;
}

/** Ca trong lịch tuần: thêm người đi cùng, máy, bàn giao. */
export interface StaffScheduleItem extends StaffShiftItem {
  pos_holder: boolean;
  pos_holder_name: string | null;
  companions: Array<{ full_name: string | null; duty: "DRIVER" | "ATTENDANT" | null }>;
  planned_trips_count: number;
  counter_device_name: string | null;
  handover_from: string | null;
  handover_to: string | null;
  is_new: boolean;
}

export interface StaffMe {
  user_id: string;
  username: string | null;
  full_name: string | null;
  phone?: string | null;
  phone_masked: string;
  company_id: string | null;
  company_name: string | null;
  roles: string[];
  pay_rates?: Array<{ duty: string; unit: "TRIP" | "HOUR"; rate: number; valid_from: string }>;
  open_shift: boolean;
  last_device: { id: string; name: string | null; kind: string; used_at: string } | null;
}

export interface StaffAbsencePreview {
  from_date: string;
  to_date: string;
  affected_shifts: StaffShiftItem[];
  urgent: boolean;
  notice_hours: number;
  hours_until_first_shift: number | null;
  blocked_code: "SHIFT_ALREADY_OPEN" | "ABSENCE_OVERLAP" | "NOTICE_TOO_SHORT" | null;
  blocked_message: string | null;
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
  planned_departure: string | null;
  punctuality: "ON_TIME" | "LATE" | "UNSCHEDULED" | null;
  late_minutes: number | null;
  handover_mid_trip?: boolean;
  credit_rule?: "DEPARTURE_SHIFT";
  shift_start_at?: string;
  shift_end_at?: string;
}

export interface StaffPlannedNotRun {
  assignment_id: string;
  work_date: string;
  planned_departure: string;
  direction: "OUT" | "BACK";
  status: "MISSED" | "PENDING_SYNC" | "UPCOMING";
}

export interface StaffTripsResponse {
  month: string;
  items: StaffTripItem[];
  planned_not_run: StaffPlannedNotRun[];
  sync_pending_assignments: string[];
  excluded_handover_trips?: StaffExcludedHandoverTrip[];
}

export interface StaffPayrollBonus {
  rule_id: string;
  duty: string;
  metric: "TRIPS" | "DAYS";
  threshold: number;
  unit_amount: number;
  achieved_value: number;
  amount: number;
}

export interface StaffPayrollNextMilestone {
  rule_id: string;
  duty: string;
  metric: "TRIPS" | "DAYS";
  threshold: number;
  amount: number;
  current: number;
  remaining: number;
}

export interface StaffPayrollAdjustment {
  id: string;
  kind: "ALLOWANCE" | "BONUS" | "BACKPAY" | "CORRECTION";
  amount: number;
  reason: string;
  reviewed_at: string | null;
}

export interface StaffPayrollResponse {
  month: string;
  disclaimer: string;
  base_pay?: number;
  bonus_pay?: number;
  adjustment_pay?: number;
  total_estimated_pay: number;
  missing_rate_duties?: string[];
  bonuses?: StaffPayrollBonus[];
  next_milestones?: StaffPayrollNextMilestone[];
  adjustments?: StaffPayrollAdjustment[];
  items: Array<{
    assignment_id: string;
    work_date: string;
    role: "CREW" | "CASHIER";
    duty: string;
    unit: "TRIP" | "HOUR";
    rate: number;
    missing_rate?: boolean;
    trips_count: number;
    hours: number;
    amount: number;
    sync_pending: boolean;
    planned_trips_count: number;
    handover_trips_count?: number;
    route_ref: string | null;
    counter_location: string | null;
    start_at: string;
    end_at: string;
    opened_at: string | null;
    closed_at: string | null;
  }>;
}

import type { RecordAttachment } from "./qaAttachment";
import type { StaffExcludedHandoverTrip } from "./qaAccount";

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
  affected_shifts: StaffShiftItem[];
  attachments?: RecordAttachment[];
}

/** Một lượt trao đổi giữa IT đơn vị và người gửi yêu cầu. */
export interface SupportMessage {
  id: string;
  author_name: string | null;
  from_it: boolean;
  body: string;
  created_at: string;
  attachments?: RecordAttachment[];
}

export interface StaffTicketItem {
  id: string;
  kind: "ACCOUNT" | "DEVICE" | "NETWORK" | "OTHER";
  description: string;
  during_shift: boolean;
  status: "OPEN" | "IN_PROGRESS" | "WAITING_MANAGER" | "RESOLVED";
  resolution: string | null;
  device_id: string | null;
  device_name: string | null;
  handled_by_name: string | null;
  created_at: string;
  resolved_at: string | null;
  messages?: SupportMessage[];
  attachments?: RecordAttachment[];
}
