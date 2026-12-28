import type { Race } from "./types.js";

export function selectNextDate(races: Race[], today: string): string | undefined {
  const ongoingDates = races
    .filter((race) => race.state === "ongoing" && race.stage_type === "multi-stage")
    .map((race) => race.date)
    .sort();

  if (ongoingDates.length > 0) {
    return ongoingDates[0];
  }

  const futureDates = races
    .map((race) => race.date)
    .filter((date) => date > today)
    .sort();

  return futureDates[0];
}
