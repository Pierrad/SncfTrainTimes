import { test } from "node:test";
import assert from "node:assert/strict";
import type { SimplifiedJourney } from "sncf-api-wrapper";
import {
  HOUR_OPTIONS,
  apiDatetime,
  departureClock,
  formatDuration,
  formatRelative,
  formatTime,
  mergeCancelled,
  requestDate,
  statusLabel,
  trainStatus,
  type Train,
} from "./trains.ts";
import { isInvalidKey, isNoSolution, isOutdatedJourney } from "./errors.ts";

type SectionSpec = { clock?: string; realClock?: string; realtime?: boolean; number?: string };

function at(clock: string, day = "2026-12-03"): Date {
  return new Date(`${day}T${clock}:00`);
}

function section({ clock = "17:12", realClock, realtime = true, number = "17637" }: SectionSpec) {
  const base = at(clock);
  const real = realClock ? at(realClock) : base;
  return {
    baseDepartureTime: base,
    departureTime: real,
    arrivalTime: new Date(real.getTime() + 3600_000),
    train: { number, code: "K6", color: "BF005F" },
    realtime,
    departureDelayMinutes: Math.round((real.getTime() - base.getTime()) / 60000),
    arrivalDelayMinutes: 0,
    stops: [],
    co2Grams: null,
  };
}

function journey(spec: SectionSpec & { sections?: SectionSpec[] } = {}): SimplifiedJourney {
  const sections = (spec.sections ?? [spec]).map(section);
  return {
    departureTime: sections[0].departureTime,
    arrivalTime: sections.at(-1)!.arrivalTime,
    durationSeconds: 3600,
    sections,
  } as unknown as SimplifiedJourney;
}

function train(spec: SectionSpec, cancelled = false): Train {
  return { journey: journey(spec), cancelled };
}

test("trainStatus: no realtime is Scheduled even without delay", () =>
  assert.equal(trainStatus(train({ realtime: false })).kind, "scheduled"));

test("trainStatus: no realtime is Scheduled even with a delay", () =>
  assert.equal(trainStatus(train({ realtime: false, realClock: "17:20" })).kind, "scheduled"));

test("trainStatus: realtime +8", () =>
  assert.deepEqual(trainStatus(train({ clock: "17:12", realClock: "17:20" })), { kind: "delayed", delayMinutes: 8 }));

test("trainStatus: realtime early is On time", () =>
  assert.deepEqual(trainStatus(train({ clock: "17:12", realClock: "17:10" })), { kind: "onTime", delayMinutes: 0 }));

test("trainStatus: cancelled wins", () =>
  assert.equal(trainStatus(train({ realClock: "17:20" }, true)).kind, "cancelled"));

test("statusLabel", () =>
  assert.deepEqual(
    [
      { kind: "cancelled", delayMinutes: 0 },
      { kind: "delayed", delayMinutes: 8 },
      { kind: "onTime", delayMinutes: 0 },
      { kind: "scheduled", delayMinutes: 0 },
    ].map((s) => statusLabel(s as ReturnType<typeof trainStatus>)),
    ["Cancelled", "+8 min", "On time", "Scheduled"],
  ));

test("formatDuration", () => assert.deepEqual([4980, 3600, 2280].map(formatDuration), ["1h23", "1h00", "38 min"]));

test("formatRelative", () => {
  const now = at("17:04");
  assert.equal(formatRelative(at("17:12"), now), "in 8 min");
  assert.equal(formatRelative(at("18:09"), now), "in 1h05");
  assert.equal(formatRelative(at("07:42", "2026-12-04"), now), "tomorrow 07:42");
  assert.equal(formatRelative(at("17:00"), now), "departed");
  assert.equal(formatRelative(new Date(now.getTime() + 30_000), now), "now");
  assert.equal(formatRelative(at("07:42", "2026-12-05"), now), "Sat, Dec 5 07:42");
});

test("formatTime shows the date only when not today", () => {
  const now = at("09:00");
  assert.equal(formatTime(at("17:12"), now), "17:12");
  assert.equal(formatTime(at("17:12", "2026-12-04"), now), "Fri, Dec 4 17:12");
});

test("requestDate: a past hour means tomorrow", () => {
  const now = new Date("2026-12-03T18:00:00");
  assert.equal(requestDate("07:00", now).toString(), new Date("2026-12-04T07:00:00").toString());
  assert.equal(requestDate("19:00", now).toString(), new Date("2026-12-03T19:00:00").toString());
  assert.equal(requestDate("now", now), now);
});

test("apiDatetime", () => assert.equal(apiDatetime(new Date("2026-12-03T17:12:00")), "20261203T171200"));

test("HOUR_OPTIONS", () => {
  assert.equal(HOUR_OPTIONS.length, 19);
  assert.equal(HOUR_OPTIONS[0], "05:00");
  assert.equal(HOUR_OPTIONS.at(-1), "23:00");
});

test("departureClock uses the first section of a journey with a transfer", () =>
  assert.equal(
    departureClock(journey({ sections: [{ clock: "17:12" }, { clock: "17:55", number: "5316" }] })),
    "17:12",
  ));

test("departureClock uses the scheduled time of a delayed train", () =>
  assert.equal(departureClock(journey({ clock: "17:12", realClock: "17:20" })), "17:12"));

test("mergeCancelled marks base-only trains inside the realtime window", () => {
  const realtime = [journey({ clock: "17:12", number: "1" }), journey({ clock: "18:12", number: "3" })];
  const base = [
    journey({ clock: "17:12", number: "1", realtime: false }),
    journey({ clock: "17:42", number: "2", realtime: false }),
    journey({ clock: "18:12", number: "3", realtime: false }),
    journey({ clock: "18:42", number: "4", realtime: false }),
  ];
  const merged = mergeCancelled(realtime, base);
  assert.deepEqual(
    merged.map((t) => [departureClock(t.journey), t.cancelled]),
    [
      ["17:12", false],
      ["17:42", true],
      ["18:12", false],
    ],
  );
  assert.equal(merged[0].journey, realtime[0]);
});

test("mergeCancelled keeps a delayed realtime train matched by its scheduled time", () => {
  const merged = mergeCancelled(
    [journey({ clock: "17:12", realClock: "17:20", number: "1" })],
    [journey({ clock: "17:12", number: "1", realtime: false })],
  );
  assert.deepEqual(
    merged.map((t) => t.cancelled),
    [false],
  );
});

test("mergeCancelled: empty realtime means every base train is cancelled", () => {
  const merged = mergeCancelled(
    [],
    [journey({ clock: "17:12", number: "1" }), journey({ clock: "17:42", number: "2" })],
  );
  assert.equal(merged.length, 2);
  assert.ok(merged.every((t) => t.cancelled));
});

test("error predicates", () => {
  assert.ok(isInvalidKey({ status: 401 }));
  assert.ok(isOutdatedJourney({ status: 404, id: "unknown_object" }));
  assert.ok(!isOutdatedJourney({ status: 404 }));
  assert.ok(isNoSolution({ status: 200, id: "no_solution" }));
  assert.ok(!isInvalidKey(new Error("x")));
  assert.ok(!isInvalidKey(undefined));
});
