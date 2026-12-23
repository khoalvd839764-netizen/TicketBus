import type { ExitMethod, ReferenceData, ReferenceItem, ReferenceKind, ReferenceResponse, RouteDetail, Direction } from "@ticketbus/api-client";
import type { StopItem } from "./stops";

/** Dữ liệu tham chiếu của ca; phần nào chưa có thì null. */
export interface RefBundle {
  assignmentId: string;
  ticketPrice: number;
  ticketPriceByDirection?: Record<Direction, number>;
  exitMethods: ExitMethod[];
  stops: Record<Direction, StopItem[]>;
  policy: Record<string, string> | null;
  blacklist: ReferenceData["BLACKLIST"]["upserts"] | null;
  revokedCerts: ReferenceData["REVOKED_CERTS"] | null;
  serverKeys: ReferenceData["SERVER_KEYS"] | null;
  plannedTrips: ReferenceData["PLANNED_TRIPS"] | null;
  loadedAt: number;
  rawItems?: ReferenceItem[];
}

const byDirection = (stops: Array<{ direction: Direction; seq: number; name: string; lat?: number; lng?: number }>, d: Direction): StopItem[] =>
  stops
    .filter((s) => s.direction === d)
    .map((s) => ({ seq: s.seq, name: s.name, lat: s.lat, lng: s.lng }))
    .sort((a, b) => a.seq - b.seq);

/** Server chưa làm API tham chiếu (BE04). */
function notSupported(err: unknown): boolean {
  const p = (err as { problem?: { status?: number; code?: string } }).problem;
  return !!p && [404, 405, 501].includes(p.status ?? 0) && p.code !== "ASSIGNMENT_NOT_FOUND";
}

export async function loadReference(
  api: {
    getPosReference: (q: { assignment_id?: string; known?: Partial<Record<ReferenceKind, number>> }) => Promise<ReferenceResponse>;
    getPublicRoute: (id: string) => Promise<RouteDetail>;
  },
  assignment: { id: string; route: { id: string } },
  now: number = Date.now(),
  known?: Partial<Record<ReferenceKind, number>>,
): Promise<RefBundle> {
  try {
    const res = await api.getPosReference({ assignment_id: assignment.id, known });
    const find = <K extends keyof ReferenceData>(kind: K) => res.items.find((i) => i.kind === kind)?.data as ReferenceData[K] | undefined;
    const route = find("ROUTE");
    if (route) {
      return {
        assignmentId: assignment.id,
        ticketPrice: route.ticket_price,
        ticketPriceByDirection: route.ticket_price_by_direction,
        exitMethods: route.exit_methods,
        stops: { OUT: byDirection(route.stops, "OUT"), BACK: byDirection(route.stops, "BACK") },
        policy: find("POLICY") ?? null,
        blacklist: find("BLACKLIST")?.upserts ?? null,
        revokedCerts: find("REVOKED_CERTS") ?? null,
        serverKeys: find("SERVER_KEYS") ?? null,
        plannedTrips: find("PLANNED_TRIPS") ?? null,
        loadedAt: now,
        rawItems: res.items,
      };
    }
    if (res.items.length > 0 || known) {
      return {
        assignmentId: assignment.id,
        ticketPrice: 0,
        exitMethods: [],
        stops: { OUT: [], BACK: [] },
        policy: find("POLICY") ?? null,
        blacklist: find("BLACKLIST")?.upserts ?? null,
        revokedCerts: find("REVOKED_CERTS") ?? null,
        serverKeys: find("SERVER_KEYS") ?? null,
        plannedTrips: find("PLANNED_TRIPS") ?? null,
        loadedAt: now,
        rawItems: res.items,
      };
    }
  } catch (err) {
    if (!notSupported(err)) throw err;
  }
  const route = await api.getPublicRoute(assignment.route.id);
  const stops = route.directions.flatMap((d) =>
    d.stops.map((s) => ({ direction: d.direction, seq: s.seq, name: s.name, lat: s.lat, lng: s.lng })),
  );
  const fareOf = (d: Direction) => route.directions.find((x) => x.direction === d)?.listed_fare ?? route.listed_fare;
  return {
    assignmentId: assignment.id,
    ticketPrice: route.listed_fare,
    ticketPriceByDirection: { OUT: fareOf("OUT"), BACK: fareOf("BACK") },
    exitMethods: route.exit_methods,
    stops: { OUT: byDirection(stops, "OUT"), BACK: byDirection(stops, "BACK") },
    policy: null,
    blacklist: null,
    revokedCerts: null,
    serverKeys: null,
    plannedTrips: null,
    loadedAt: now,
  };
}

/** Giá vé lẻ của chiều đang chạy. */
export const cashPrice = (ref: Pick<RefBundle, "ticketPrice" | "ticketPriceByDirection">, direction: Direction) =>
  ref.ticketPriceByDirection?.[direction] ?? ref.ticketPrice;
