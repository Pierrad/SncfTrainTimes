import type { SimplifiedJourney } from "sncf-api-wrapper";
import type { Journey } from "../types";

export type Section = SimplifiedJourney["sections"][number];
export type Train = { journey: SimplifiedJourney; cancelled: boolean };
export type TrainStatus = { kind: "cancelled" | "delayed" | "onTime" | "scheduled"; delayMinutes: number };

const pad = (n: number) => String(n).padStart(2, "0");

export const HOUR_OPTIONS: string[] = Array.from({ length: 19 }, (_, i) => `${pad(i + 5)}:00`);

export function firstSection(journey: SimplifiedJourney): Section | undefined {
  return journey.sections[0];
}

export function baseDeparture(journey: SimplifiedJourney): Date {
  const first = firstSection(journey);
  return first?.baseDepartureTime ?? first?.departureTime ?? journey.departureTime;
}

export function departureClock(journey: SimplifiedJourney): string {
  return formatClock(baseDeparture(journey));
}

export function realDeparture(journey: SimplifiedJourney): Date {
  return firstSection(journey)?.departureTime ?? journey.departureTime;
}

export function trainStatus(train: Train): TrainStatus {
  if (train.cancelled) return { kind: "cancelled", delayMinutes: 0 };
  const first = firstSection(train.journey);
  if (!first?.realtime) return { kind: "scheduled", delayMinutes: 0 };
  const delay = first.departureDelayMinutes ?? 0;
  return delay > 0 ? { kind: "delayed", delayMinutes: delay } : { kind: "onTime", delayMinutes: 0 };
}

export function statusLabel(status: TrainStatus): string {
  switch (status.kind) {
    case "cancelled":
      return "Cancelled";
    case "delayed":
      return `+${status.delayMinutes} min`;
    case "onTime":
      return "On time";
    case "scheduled":
      return "Scheduled";
  }
}

export function formatClock(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function formatTime(date: Date, now: Date): string {
  if (sameDay(date, now)) return formatClock(date);
  const day = date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return `${day} ${formatClock(date)}`;
}

export function formatRelative(date: Date, now: Date): string {
  const minutes = Math.floor((date.getTime() - now.getTime()) / 60000);
  if (date < now) return "departed";
  if (minutes < 1) return "now";
  if (minutes < 60) return `in ${minutes} min`;
  if (sameDay(date, now)) return `in ${Math.floor(minutes / 60)}h${pad(minutes % 60)}`;
  if (sameDay(date, addDays(now, 1))) return `tomorrow ${formatClock(date)}`;
  return formatTime(date, now);
}

export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h${pad(minutes % 60)}`;
}

export function apiDatetime(date: Date): string {
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  return `${day}T${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

// ponytail: assumes the Mac runs on Paris time, like the wrapper's isoDateTimeToDate
export function dateAt(clock: string, day: Date): Date {
  const [hours, minutes] = clock.split(":").map(Number);
  const date = new Date(day);
  date.setHours(hours, minutes, 0, 0);
  return date;
}

export function requestDate(choice: string, now: Date): Date {
  if (choice === "now") return now;
  const today = dateAt(choice, now);
  return today < now ? dateAt(choice, addDays(now, 1)) : today;
}

export function sameJourney(a: Journey, b: Journey): boolean {
  return a.departure.code === b.departure.code && a.arrival.code === b.arrival.code;
}

const trainKey = (journey: SimplifiedJourney) => `${firstSection(journey)?.train?.number}@${departureClock(journey)}`;

// A train in the base schedule but missing from the realtime answer was cancelled
export function mergeCancelled(realtime: SimplifiedJourney[], base: SimplifiedJourney[]): Train[] {
  const realtimeKeys = new Set(realtime.map(trainKey));
  const latest = Math.max(...realtime.map((j) => baseDeparture(j).getTime()));
  const cancelled = base.filter(
    (j) => !realtimeKeys.has(trainKey(j)) && (realtime.length === 0 || baseDeparture(j).getTime() <= latest),
  );
  return [
    ...realtime.map((journey) => ({ journey, cancelled: false })),
    ...cancelled.map((journey) => ({ journey, cancelled: true })),
  ].sort((a, b) => baseDeparture(a.journey).getTime() - baseDeparture(b.journey).getTime());
}
