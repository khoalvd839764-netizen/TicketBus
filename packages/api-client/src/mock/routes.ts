import seedData from "../../../../data/processed/seed_routes.json";
import type { Direction, FareMode, ReferenceRoute, RouteDetail, RouteRef, RouteSummary, Stop } from "../types";

interface RawStop {
  seq: number;
  osm_id: number;
  name: string;
  lat: number;
  lng: number;
  km: number;
}

interface RawRoute {
  ref: string;
  direction: Direction;
  from: string;
  to: string;
  length_km: number;
  stops: RawStop[];
}

interface RawSeedFile {
  routes: RawRoute[];
}

const rawRoutes = (seedData as RawSeedFile).routes;

function routeIdFor(ref: string): string {
  return `route-${ref.padStart(3, "0")}`;
}

function fareModeFor(ref: string): FareMode {
  return ref === "150" ? "STOP_COUNT" : "FLAT";
}

/** Tuyến theo số trạm niêm yết bậc cao nhất. */
function listedFareFor(ref: string): number {
  return ref === "150" ? 15000 : 7000;
}

/** Theo db/seed/seed_m1.py. */
export function companyIdFor(ref: string): "comp-samco" | "comp-htx" {
  return ref === "19" || ref === "53" ? "comp-htx" : "comp-samco";
}

export const COMPANY_NAMES = {
  "comp-samco": "CTCP Xe khách Sài Gòn (SaigonBus)",
  "comp-htx": "CTCP Xe khách Phương Trang (FUTA Bus Lines)",
} as const;

function buildRoutes(): RouteDetail[] {
  const byRef = new Map<string, RawRoute[]>();
  for (const r of rawRoutes) {
    const list = byRef.get(r.ref) ?? [];
    list.push(r);
    byRef.set(r.ref, list);
  }

  const result: RouteDetail[] = [];
  for (const [ref, dirs] of Array.from(byRef.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    const outDir = dirs.find((d) => d.direction === "OUT") ?? dirs[0];
    const fareMode = fareModeFor(ref);
    result.push({
      id: routeIdFor(ref),
      ref,
      name: `${outDir.from} – ${outDir.to}`,
      company_name: COMPANY_NAMES[companyIdFor(ref)],
      fare_mode: fareMode,
      listed_fare: listedFareFor(ref),
      exit_methods: fareMode === "STOP_COUNT" ? ["APP", "READER"] : [],
      directions: dirs.map((d) => ({
        direction: d.direction,
        from: d.from,
        to: d.to,
        listed_fare: listedFareFor(ref),
        stops: d.stops.map<Stop>((s) => ({
          id: `stop-${ref}-${d.direction.toLowerCase()}-${s.seq}`,
          seq: s.seq,
          name: s.name,
          lat: s.lat,
          lng: s.lng,
        })),
      })),
    });
  }
  return result;
}

export const SEED_ROUTES: RouteDetail[] = buildRoutes();

export function listRouteSummaries(): RouteSummary[] {
  return SEED_ROUTES.map(({ id, ref, name, company_name, fare_mode, listed_fare }) => ({
    id,
    ref,
    name,
    company_name,
    fare_mode,
    listed_fare,
  }));
}

export function getRouteDetail(routeId: string): RouteDetail | undefined {
  return SEED_ROUTES.find((r) => r.id === routeId || r.ref === routeId);
}

export function getRouteRef(routeId: string): RouteRef {
  const found = getRouteDetail(routeId) ?? SEED_ROUTES[0];
  return { id: found.id, ref: found.ref, name: found.name };
}

export function getReferenceRoute(routeId: string): ReferenceRoute {
  const r = getRouteDetail(routeId) ?? SEED_ROUTES[0];
  return {
    id: r.id,
    ref: r.ref,
    name: r.name,
    fare_mode: r.fare_mode,
    exit_methods: r.exit_methods,
    ticket_price: r.listed_fare,
    stops: r.directions.flatMap((d) =>
      d.stops.map((s) => ({
        direction: d.direction,
        seq: s.seq,
        stop_id: s.id,
        name: s.name,
        lat: s.lat,
        lng: s.lng,
      })),
    ),
  };
}
