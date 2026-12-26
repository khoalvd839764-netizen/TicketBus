import type { Direction } from "@ticketbus/api-client";

export interface StopItem {
  seq: number;
  name: string;
  lat?: number;
  lng?: number;
}

export interface StopView {
  current: StopItem | null;
  next: StopItem | null;
  remaining: number;
  atLast: boolean;
}

export function stopView(stops: StopItem[], index: number): StopView {
  if (!stops.length) return { current: null, next: null, remaining: 0, atLast: false };
  const i = Math.max(0, Math.min(stops.length - 1, index));
  return { current: stops[i], next: stops[i + 1] ?? null, remaining: stops.length - 1 - i, atLast: i === stops.length - 1 };
}

export const moveStop = (length: number, index: number, delta: number) => Math.max(0, Math.min(Math.max(0, length - 1), index + delta));

export const directionName = (d: Direction) => (d === "BACK" ? "chiều về" : "chiều đi");
