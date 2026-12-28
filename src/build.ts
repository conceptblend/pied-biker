import type { Output, OutputRace, Race, StartlistStatus } from "./types.js";

export function buildOutputRace(
  race: Race,
  status: StartlistStatus,
  matchedRiders: string[],
): OutputRace {
  throw new Error("not implemented");
}

export function buildOutput(
  generatedAt: string,
  raceDate: string | null,
  races: OutputRace[],
): Output {
  throw new Error("not implemented");
}
