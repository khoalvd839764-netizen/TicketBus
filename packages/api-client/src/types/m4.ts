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
