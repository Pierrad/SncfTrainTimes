import { SimplifiedJourney, simplifiedJourneys } from "sncf-api-wrapper";
import { FollowedTrain, Journey } from "../types";
import { isNoSolution } from "./errors";
import { Train, apiDatetime, dateAt, departureClock, mergeCancelled, realDeparture } from "./trains";

export type FollowedOccurrence = { followed: FollowedTrain; day: Date; train?: Train }; // train undefined = not running that day

const HOUR = 3600_000;

async function search(
  apiKey: string,
  journey: Journey,
  from: Date,
  count: number,
  freshness: "realtime" | "base_schedule",
): Promise<SimplifiedJourney[]> {
  try {
    return await simplifiedJourneys(apiKey, {
      from: journey.departure.code,
      to: journey.arrival.code,
      datetime: apiDatetime(from),
      datetime_represents: "departure",
      data_freshness: freshness,
      count,
    });
  } catch (e) {
    if (isNoSolution(e)) return [];
    throw e;
  }
}

export async function fetchTrains(apiKey: string, journey: Journey, from: Date, count = 10): Promise<Train[]> {
  const [realtime, base] = await Promise.all([
    search(apiKey, journey, from, count, "realtime"),
    search(apiKey, journey, from, count, "base_schedule"),
  ]);
  return mergeCancelled(realtime, base);
}

export async function fetchNextDeparture(apiKey: string, journey: Journey, now: Date): Promise<Train | undefined> {
  const [next] = await search(apiKey, journey, now, 1, "realtime");
  return next && { journey: next, cancelled: false };
}

function startOfDay(date: Date, offsetDays: number): Date {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() + offsetDays);
  return day;
}

async function nextOccurrence(apiKey: string, followed: FollowedTrain, now: Date): Promise<FollowedOccurrence> {
  for (const offset of [0, 1]) {
    const day = startOfDay(now, offset);
    const at = dateAt(followed.departureTime, day);
    // ponytail: a followed train more than 2h past its time today is looked up tomorrow
    if (offset === 0 && at.getTime() < now.getTime() - 2 * HOUR) continue;
    const train = (await fetchTrains(apiKey, followed, at, 3)).find(
      (t) => departureClock(t.journey) === followed.departureTime,
    );
    if (train && (train.cancelled || realDeparture(train.journey) >= now)) return { followed, day, train };
    if (!train && at >= now) return { followed, day };
  }
  return { followed, day: startOfDay(now, 1) };
}

export function occurrenceDeparture(o: FollowedOccurrence): Date {
  return o.train ? realDeparture(o.train.journey) : dateAt(o.followed.departureTime, o.day);
}

export async function fetchFollowedOccurrences(
  apiKey: string,
  followed: FollowedTrain[],
  now: Date,
): Promise<FollowedOccurrence[]> {
  const occurrences = await Promise.all(followed.map((f) => nextOccurrence(apiKey, f, now)));
  return occurrences.sort((a, b) => occurrenceDeparture(a).getTime() - occurrenceDeparture(b).getTime());
}
