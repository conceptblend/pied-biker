import { existsSync } from "node:fs";
import { readFile as fsReadFile, writeFile as fsWriteFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOutput, buildOutputRace } from "./build.js";
import { extractEmbeddedJson, parseRacesPage, parseStartlist } from "./domestique.js";
import { fetchText as defaultFetchText } from "./fetch.js";
import { isDebug, log } from "./log.js";
import { selectNextDate } from "./select.js";
import type { Output, OutputRace, StartlistStatus } from "./types.js";

export const RACES_URL = "https://www.domestiquecycling.com/en/cycling-races/";

export interface RunDeps {
  fetchText: (url: string) => Promise<string>;
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<void>;
  rootDir: string;
  now: () => Date;
}

const moduleDir = dirname(fileURLToPath(import.meta.url));
const defaultRootDir = resolve(moduleDir, "../..");

async function dumpDebugData(
  html: string,
  rootDir: string,
  writeFile: RunDeps["writeFile"],
): Promise<void> {
  const calendar = extractEmbeddedJson(html, "race_calendar");
  await writeFile(
    join(rootDir, "debug_race_calendar.json"),
    `${JSON.stringify(calendar, null, 2)}\n`,
  );
  log("fetch_races", "race_calendar dumped to debug_race_calendar.json");

  try {
    const matchcenter = extractEmbeddedJson(html, "matchcenter");
    await writeFile(
      join(rootDir, "debug_matchcenter.json"),
      `${JSON.stringify(matchcenter, null, 2)}\n`,
    );
    log("fetch_races", "matchcenter dumped to debug_matchcenter.json");
  } catch {
    log("fetch_races", "matchcenter not found; skipping debug_matchcenter.json");
  }
}

function loadWatchlist(content: string): string[] {
  return content
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "");
}

export async function run(overrides: Partial<RunDeps> = {}): Promise<Output> {
  const fetchText = overrides.fetchText ?? defaultFetchText;
  const readFile = overrides.readFile ?? ((path: string) => fsReadFile(path, "utf8"));
  const writeFile =
    overrides.writeFile ?? ((path: string, content: string) => fsWriteFile(path, content, "utf8"));
  const rootDir = overrides.rootDir ?? defaultRootDir;
  const now = overrides.now ?? (() => new Date());

  const currentTime = now();
  const generatedAt = currentTime.toISOString().replace(/\.\d{3}Z$/, "Z");
  const today = currentTime.toISOString().slice(0, 10);
  log("find_next_race", `--- run started generated_at=${generatedAt} ---`);

  const watchlist = loadWatchlist(await readFile(join(rootDir, "riders.txt")));
  log("find_next_race", `Loaded ${watchlist.length} riders from riders.txt`);

  log("fetch_races", `Fetching races. today=${today} url=${RACES_URL}`);
  const racesHtml = await fetchText(RACES_URL);
  log("fetch_races", `HTML fetched. size=${racesHtml.length} bytes`);

  if (isDebug()) {
    await dumpDebugData(racesHtml, rootDir, writeFile);
  }

  const races = parseRacesPage(racesHtml);
  log("fetch_races", `Parsed ${races.length} upcoming/ongoing UWT races`);

  if (races.length === 0) {
    const empty = buildOutput(generatedAt, null, []);
    await writeJson(join(rootDir, "output.json"), empty, writeFile);
    console.log("No upcoming races found. Wrote empty output.json.");
    log("find_next_race", "Wrote empty output.json.");
    return empty;
  }

  const nextDate = selectNextDate(races, today);
  log("find_next_race", `next_date=${nextDate}`);

  const racesOnDate = races.filter((race) => race.date === nextDate);
  log("find_next_race", `Races on next_date: ${racesOnDate.length}`);

  const outputRaces: OutputRace[] = [];
  for (const race of racesOnDate) {
    const startlistUrl = `${race.edition_url}startlist/`;
    log("find_next_race", `Processing race: ${race.title} (${race.date}) url=${race.edition_url}`);
    log("fetch_startlist", `Fetching startlist. url=${startlistUrl}`);
    const startlistHtml = await fetchText(startlistUrl);
    log("fetch_startlist", `HTML fetched. size=${startlistHtml.length} bytes`);

    const startlist = parseStartlist(startlistHtml);
    log("fetch_startlist", `Riders found: ${startlist.length}`);

    let status: StartlistStatus;
    let matchedRiders: string[] = [];
    if (startlist.length === 0) {
      status = "unavailable";
    } else {
      const startlistSet = new Set(startlist);
      matchedRiders = watchlist.filter((rider) => startlistSet.has(rider));
      status = matchedRiders.length > 0 ? "matched" : "no_match";
    }

    log(
      "find_next_race",
      `Result for ${race.title}: status=${status} matched=${matchedRiders.length}`,
    );
    console.log(`${status}: ${race.title} (${race.date})`);
    outputRaces.push(buildOutputRace(race, status, matchedRiders));
  }

  const output = buildOutput(generatedAt, nextDate ?? null, outputRaces);
  await writeJson(join(rootDir, "output.json"), output, writeFile);
  log("find_next_race", "Wrote output.json.");
  return output;
}

async function writeJson(
  path: string,
  value: unknown,
  writeFile: RunDeps["writeFile"],
): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

async function main(): Promise<void> {
  const envPath = join(defaultRootDir, ".env");
  if (existsSync(envPath)) {
    try {
      process.loadEnvFile(envPath);
    } catch {
      // Ignore an unreadable/malformed .env; configuration falls back to the environment.
    }
  }
  await run();
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exitCode = 1;
  });
}
