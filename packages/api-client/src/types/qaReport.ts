export type VersionState = "ACTIVE" | "UPCOMING" | "EXPIRED";

export interface FareGroupVersionItem {
  id: string;
  base_fare: number;
  valid_from: string;
  valid_to: string | null;
  status: VersionState;
  stop_bands: Array<{ from_stops: number; to_stops: number | null; fare: number }>;
}

export interface FareGroupVersionsResponse {
  fare_group_id: string;
  name: string;
  items: FareGroupVersionItem[];
}

export interface RouteVersionItem {
  id: string;
  name: string;
  fare_group_id: string | null;
  fare_group_name: string | null;
  fare_mode: string | null;
  exit_methods: string | null;
  valid_from: string;
  valid_to: string | null;
  status: VersionState;
}

export interface RouteVersionsResponse {
  route_id: string;
  ref: string;
  name: string;
  items: RouteVersionItem[];
}

export interface ChangeNoticeItem {
  change_request_id: string;
  kind: string;
  target_key: string;
  reason: string;
  decision_no: string | null;
  effective_from: string | null;
  status: string;
  notice: Record<string, unknown> | null;
  reminded_at: string | null;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  notification_count: number;
  last_sent_at: string | null;
}
