import type { TimetableItem } from "./dot8";

export interface UpdateTimetablePayload {
  mode?: TimetableItem["mode"];
  headway_rules?: Record<string, unknown>;
  departure_times?: string[];
  duration_min?: number;
  valid_from?: string;
}

export interface DeleteTimetableResult {
  deleted: boolean;
  id: string;
}

export interface TimetableCsvImportRow {
  row: number;
  route_ref: string;
  route_name: string | null;
  direction: string;
  day_type: string;
  mode: string;
  valid_from: string;
  duration_min: number | null;
  trips_count: number;
  first_time: string | null;
  last_time: string | null;
  ok: boolean;
  error_code: string | null;
  error_message: string | null;
}

export interface TimetableCsvImportResult {
  dry_run: boolean;
  total: number;
  valid_count: number;
  error_count: number;
  created_count: number;
  affected_shift_dates: string[];
  items: TimetableCsvImportRow[];
}
