import type {
  ExitSignalRequest,
  ExitSignalResponse,
  JourneySearchRequest,
  JourneySearchResponse,
  PickupCreateRequest,
  PickupResponse,
  PlaceSearchItem,
  PlaceSearchRequest,
  PlaceSearchResponse,
  PosExitSignalsResponse,
  PosPickupsResponse,
  RouteShapeResponse,
  WalkRouteResponse,
} from "../../types";
import { fail, type Endpoint } from "../core";

const mockSignals = new Map<string, { id: string; scanOnId: string; stop: { seq: number; name: string } | null; createdAt: string; delivered: boolean }>();

let mockPickup: PickupResponse | null = null;

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();

export const m4Endpoints: Endpoint[] = [
  {
    method: "POST",
    pattern: "/api/v1/passenger/exit-signals",
    roles: ["PASSENGER"],
    handle: ({ body }) => {
      const b = (body ?? {}) as Partial<ExitSignalRequest>;
      if (!b.signal_id || !b.scan_on_id) fail(422, "VALIDATION_ERROR", "Thiếu signal_id hoặc scan_on_id.");
      for (const s of mockSignals.values()) {
        if (s.scanOnId === b.scan_on_id) {
          return { signal_id: s.id, stop: s.stop, delivered: s.delivered } satisfies ExitSignalResponse;
        }
      }
      if (mockSignals.has(b.signal_id!)) {
        fail(422, "VALIDATION_ERROR", "signal_id đã thuộc lượt khác.");
      }
      const row = {
        id: b.signal_id!,
        scanOnId: b.scan_on_id!,
        stop: b.lat != null && b.lng != null && b.accuracy_m != null && b.accuracy_m <= 50 ? { seq: 3, name: "Trạm mẫu" } : null,
        createdAt: new Date().toISOString(),
        delivered: false,
      };
      mockSignals.set(row.id, row);
      return { signal_id: row.id, stop: row.stop, delivered: row.delivered } satisfies ExitSignalResponse;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/exit-signals/{signal_id}",
    roles: ["PASSENGER"],
    handle: ({ params }) => {
      const row = mockSignals.get(params.signal_id);
      if (!row) fail(404, "NOT_FOUND", "Không tìm thấy tín hiệu.");
      return { signal_id: row!.id, stop: row!.stop, delivered: row!.delivered } satisfies ExitSignalResponse;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/pos/exit-signals",
    roles: ["CREW"],
    handle: () => {
      const now = Date.now();
      const items = [...mockSignals.values()]
        .filter((s) => now - Date.parse(s.createdAt) <= 60_000)
        .map((s) => {
          s.delivered = true;
          return { id: s.id, stop: s.stop, created_at: s.createdAt };
        });
      return { items } satisfies PosExitSignalsResponse;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/pickup-requests",
    roles: ["PASSENGER"],
    handle: ({ body }) => {
      const b = body as unknown as PickupCreateRequest;
      if (!b?.request_id) fail(422, "VALIDATION_ERROR", "Thiếu request_id.");
      mockPickup = {
        request_id: b.request_id,
        status: "OPEN",
        stop: { seq: b.from_seq, name: "Bến Thành" },
        routes: ["01"],
        expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
        delivered: false,
        nearest_bus: null,
        show_stops: 5,
      };
      return mockPickup;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/pickup-requests/{request_id}",
    roles: ["PASSENGER"],
    handle: ({ params }) => {
      if (mockPickup?.request_id !== params.request_id) fail(404, "NOT_FOUND", "Không tìm thấy yêu cầu.");
      return mockPickup!;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/pickup-requests/{request_id}/close",
    roles: ["PASSENGER"],
    handle: ({ params, body }) => {
      if (mockPickup?.request_id !== params.request_id) fail(404, "NOT_FOUND", "Không tìm thấy yêu cầu.");
      mockPickup = { ...mockPickup!, status: (body as { reason: PickupResponse["status"] }).reason, delivered: false, nearest_bus: null };
      return mockPickup;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/pos/pickup-requests",
    roles: ["CREW"],
    handle: () => {
      if (mockPickup?.status !== "OPEN") return { items: [] } satisfies PosPickupsResponse;
      mockPickup = { ...mockPickup, delivered: true, nearest_bus: { route_ref: "01", stops_away: 2 } };
      return { items: [{ stop: mockPickup.stop, stops_away: 2, waiting: 1 }] } satisfies PosPickupsResponse;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/public/walk-route",
    roles: [],
    handle: ({ body }) => {
      const { from, to } = body as unknown as JourneySearchRequest;
      return {
        distance_m: 150,
        path: [[from.lat, from.lng], [from.lat, to.lng], [to.lat, to.lng]],
        steps: [
          { text: "Đi theo Lê Lợi", turn: "depart", distance_m: 100, lat: from.lat, lng: from.lng },
          { text: "Rẽ phải", turn: "right", distance_m: 50, lat: from.lat, lng: to.lng },
          { text: "Tới nơi", turn: "arrive", distance_m: 0, lat: to.lat, lng: to.lng },
        ],
      } satisfies WalkRouteResponse;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/public/places/search",
    roles: [],
    handle: ({ body }) => {
      const b = (body ?? {}) as Partial<PlaceSearchRequest>;
      // Lọc theo từ khóa, không phân biệt dấu, để thử được trạng thái không tìm thấy
      const words = plain(b.q ?? "").split(/\s+/).filter(Boolean);
      const all: PlaceSearchItem[] = [
        {
          id: "mock-place-1",
          kind: "PLACE",
          name: "Chợ Bến Thành",
          address: "Lê Lợi, Quận 1",
          category: "market",
          lat: 10.7725,
          lng: 106.698,
          distance_m: 120,
        },
        {
          id: "mock-stop-1",
          kind: "STOP",
          name: "Bệnh viện Chợ Rẫy",
          address: "Trạm xe buýt",
          category: "bus_stop",
          lat: 10.7579,
          lng: 106.6596,
          distance_m: 4200,
        },
      ];
      const found = all.filter((p) => {
        const text = plain(`${p.name} ${p.address ?? ""}`);
        return words.every((w) => text.includes(w));
      });
      return { items: found.slice(0, b.limit ?? 10) } satisfies PlaceSearchResponse;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/public/journeys/search",
    roles: [],
    handle: () => {
      return {
        options: [
          {
            labels: ["FASTEST", "CHEAPEST", "LEAST_WALK"],
            duration_min: 28,
            walk_m: 260,
            transfers: 0,
            fare: { min_balance: 15000, expected: 7000 },
            legs: [
              { mode: "WALK", distance_m: 120, duration_min: 2, path: [[10.7725, 106.698], [10.7721, 106.697]] },
              {
                mode: "BUS",
                route: { id: "mock-r-01", ref: "01", name: "Bến Thành - Chợ Lớn" },
                direction: "OUT",
                from_stop: { seq: 1, name: "Bến Thành", lat: 10.7721, lng: 106.697 },
                to_stop: { seq: 8, name: "Bệnh viện Chợ Rẫy", lat: 10.7579, lng: 106.6596 },
                stops_count: 7,
                wait_min: 10,
                duration_min: 14,
                fare: { on_board: 15000, expected: 7000, free_transfer: false },
                path: [[10.7721, 106.697], [10.764, 106.678], [10.7579, 106.6596]],
              },
              { mode: "WALK", distance_m: 140, duration_min: 2, path: [[10.7579, 106.6596], [10.7576, 106.6592]] },
            ],
          },
        ],
      } satisfies JourneySearchResponse;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/public/routes/{route_id}/shape",
    roles: [],
    handle: ({ params }) => {
      return {
        route_id: params.route_id,
        direction: "OUT",
        path: [
          [10.7725, 106.698],
          [10.765, 106.68],
          [10.7579, 106.6596],
        ],
      } satisfies RouteShapeResponse;
    },
  },
];
