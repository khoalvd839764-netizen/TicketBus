import type { ExitMethod, ReferenceData, ReferenceResponse, RouteDetail, Direction } from "@ticketbus/api-client";
import type { StopItem } from "./stops";

/** Dữ liệu tham chiếu của ca; phần nào chưa có thì null. */
export interface RefBundle {
  assignmentId: string;
  ticketPrice: number;
  exitMethods: ExitMethod[];
  stops: Record<Direction, StopItem[]>;
  policy: Record<string, string> | null;
  blacklist: ReferenceData["BLACKLIST"]["upserts"] | null;
  plannedTrips: ReferenceData["PLANNED_TRIPS"] | null;
  loadedAt: number;
}

const byDirection = (stops: Array<{ direction: Direction; seq: number; name: string }>, d: Direction): StopItem[] =>
  stops
    .filter((s) => s.direction === d)
    .map((s) => ({ seq: s.seq, name: s.name }))
    .sort((a, b) => a.seq - b.seq);

/** Server chưa làm API tham chiếu (BE04). */
function notSupported(err: unknown): boolean {
  const p = (err as { problem?: { status?: number; code?: string } }).problem;
  return !!p && [404, 405, 501].includes(p.status ?? 0) && p.code !== "ASSIGNMENT_NOT_FOUND";
}

export async function loadReference(
  api: {
    getPosReference: (q: { assignment_id?: string }) => Promise<ReferenceResponse>;
    getPublicRoute: (id: string) => Promise<RouteDetail>;
  },
  assignment: { id: string; route: { id: string } },
  now: number = Date.now(),
): Promise<RefBundle> {
  try {
    const res = await api.getPosReference({ assignment_id: assignment.id });
    const find = <K extends keyof ReferenceData>(kind: K) => res.items.find((i) => i.kind === kind)?.data as ReferenceData[K] | undefined;
    const route = find("ROUTE");
    if (route) {
      return {
        assignmentId: assignment.id,
        ticketPrice: route.ticket_price,
        exitMethods: route.exit_methods,
        stops: { OUT: byDirection(route.stops, "OUT"), BACK: byDirection(route.stops, "BACK") },
        policy: find("POLICY") ?? null,
        blacklist: find("BLACKLIST")?.upserts ?? null,
        plannedTrips: find("PLANNED_TRIPS") ?? null,
        loadedAt: now,
      };
    }
  } catch (err) {
    if (!notSupported(err)) throw err;
  }
  const route = await api.getPublicRoute(assignment.route.id);
  const stops = route.directions.flatMap((d) => d.stops.map((s) => ({ direction: d.direction, seq: s.seq, name: s.name })));
  return {
    assignmentId: assignment.id,
    ticketPrice: route.listed_fare,
    exitMethods: route.exit_methods,
    stops: { OUT: byDirection(stops, "OUT"), BACK: byDirection(stops, "BACK") },
    policy: null,
    blacklist: null,
    plannedTrips: null,
    loadedAt: now,
  };
}
