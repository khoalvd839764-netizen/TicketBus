// Hợp đồng API Mốc 4 (docs/06-api/moc-4.md)

export interface ExitSignalStop {
  seq: number;
  name: string;
}

export interface ExitSignalRequest {
  signal_id: string;
  scan_on_id: string;
  lat?: number | null;
  lng?: number | null;
  accuracy_m?: number | null;
}

export interface ExitSignalResponse {
  signal_id: string;
  stop: ExitSignalStop | null;
  delivered: boolean;
}

export interface PosExitSignalItem {
  id: string;
  stop: ExitSignalStop | null;
  created_at: string;
}

export interface PosExitSignalsResponse {
  items: PosExitSignalItem[];
}

// --- Mốc 4 mục 2: Tìm địa điểm và gợi ý tuyến ---

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface PlaceSearchRequest {
  q: string;
  near?: LatLngPoint | null;
  limit?: number;
}

export interface PlaceSearchItem {
  id: string;
  kind: "PLACE" | "STOP";
  name: string;
  address: string | null;
  category: string | null;
  lat: number;
  lng: number;
  distance_m: number | null;
}

export interface PlaceSearchResponse {
  items: PlaceSearchItem[];
}

export interface JourneySearchRequest {
  from: LatLngPoint;
  to: LatLngPoint;
}

export interface JourneyWalkLeg {
  mode: "WALK";
  distance_m: number;
  duration_min: number;
  path: Array<[number, number]>;
}

export interface JourneyStopRef {
  seq: number;
  name: string;
  lat: number;
  lng: number;
}

export interface JourneyBusLeg {
  mode: "BUS";
  route: { id: string; ref: string; name: string };
  direction: "OUT" | "BACK";
  from_stop: JourneyStopRef;
  to_stop: JourneyStopRef;
  stops_count: number;
  wait_min: number;
  duration_min: number;
  fare: {
    on_board: number;
    expected: number;
    free_transfer: boolean;
  };
  path: Array<[number, number]>;
}

export type JourneyLeg = JourneyWalkLeg | JourneyBusLeg;
export type JourneyLabel = "FASTEST" | "LEAST_WALK" | "CHEAPEST";

export interface JourneyOption {
  labels: JourneyLabel[];
  duration_min: number;
  walk_m: number;
  transfers: number;
  fare: {
    min_balance: number;
    expected: number;
  };
  legs: JourneyLeg[];
}

export interface JourneyNearestStop {
  name: string;
  lat: number;
  lng: number;
  distance_m: number;
}

export interface JourneySearchResponse {
  options: JourneyOption[];
  nearest_stop?: JourneyNearestStop | null;
}

export interface RouteShapeResponse {
  route_id: string;
  direction: "OUT" | "BACK";
  path: Array<[number, number]>;
}

// --- Mốc 4 mục 3: Báo xe đón ---

export interface PickupCreateRequest {
  request_id: string;
  route_id: string;
  direction: "OUT" | "BACK";
  from_seq: number;
  to_seq: number;
  lat: number;
  lng: number;
  accuracy_m: number;
  is_mocked?: boolean;
}

export type PickupCloseReason = "CANCELLED" | "LEFT_STOP" | "BOARDED";
export type PickupStatus = "OPEN" | "EXPIRED" | "REPLACED" | PickupCloseReason;

export interface PickupResponse {
  request_id: string;
  status: PickupStatus;
  stop: { seq: number; name: string };
  /** Số tuyến được báo, tuyến khách chọn đứng đầu. */
  routes: string[];
  expires_at: string;
  /** Đang hiện trên máy soát vé của ít nhất một xe. */
  delivered: boolean;
  nearest_bus: { route_ref: string; stops_away: number } | null;
  /** Xe còn cách tối đa bấy nhiêu trạm thì nhân viên mới thấy. */
  show_stops: number;
}

export interface PosPickupItem {
  stop: { seq: number; name: string };
  stops_away: number;
  waiting: number;
}

export interface PosPickupsResponse {
  items: PosPickupItem[];
}

// --- Mốc 4 mục 4: Đường đi bộ ---

export interface WalkStep {
  text: string;
  /** Hướng rẽ của OSRM: "left", "slight right", "uturn", "straight", "depart", "arrive"… */
  turn: string;
  /** Mét từ chỗ này tới chỉ dẫn kế. */
  distance_m: number;
  lat: number;
  lng: number;
}

export interface WalkRouteResponse {
  distance_m: number;
  path: Array<[number, number]>;
  steps: WalkStep[];
}
