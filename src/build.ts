import type { Output, OutputRace, Race, StartlistStatus } from "./types.js";

export function buildOutputRace(
  race: Race,
  status: StartlistStatus,
  matchedRiders: string[],
): OutputRace {
  const stageInfo =
    race.stage_type === "multi-stage" &&
    race.total_stages !== null &&
    race.total_stages > 1
      ? `Stage ${race.stage_number} of ${race.total_stages}`
      : null;

  const url =
    race.discipline === "cyclocross"
      ? race.edition_url
      : `${race.edition_url}startlist/`;

  return {
    name: race.title,
    date: race.date,
    url,
    country: race.country,
    discipline: race.discipline,
    classification: race.classification,
    time_start: race.time_start,
    time_end: race.time_end,
    distance: race.distance,
    location_start: race.location_start,
    location_end: race.location_end,
    stage_info: stageInfo,
    startlist_status: status,
    matched_riders: matchedRiders,
  };
}

export function buildOutput(
  generatedAt: string,
  raceDate: string | null,
  races: OutputRace[],
): Output {
  return {
    generated_at: generatedAt,
    race_date: raceDate,
    races,
  };
}
