import { existsSync } from "node:fs";
import { readFile as fsReadFile, writeFile as fsWriteFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildOutput, buildOutputRace } from "./build.js";
import { extractStartlistPdfUrl, parseCxParticipantsPdf } from "./cx-startlist.js";
import {
  findUciWorldsHubUrl,
  parseUciWorldsDetailPage,
  parseUciWorldsHubPage,
  parseWorldCupCalendarPage,
  uciWorldsTargetYear,
} from "./cyclocross.js";
import { extractEmbeddedJson, parseRacesPage, parseStartlist } from "./domestique.js";
import {
  fetchBytes as defaultFetchBytes,
  fetchBytesIfPresent as defaultFetchBytesIfPresent,
  fetchText as defaultFetchText,
} from "./fetch.js";
import { isDebug, log } from "./log.js";
import { matchRiders } from "./names.js";
import { selectNextDate } from "./select.js";
import type { Output, OutputRace, Race, StartlistStatus } from "./types.js";

export const RACES_URL = "https://www.domestiquecycling.com/en/cycling-races/";
export const WC_CALENDAR_URL =
  "https://www.ucicyclocrossworldcup.com/en/calendar";
export const UCI_CX_DISCIPLINE_URL =
  "https://www.uci.org/discipline/cyclo-cross/27qDl3RfvZBNwx1GhqJTwj?tab=races-results";

export interface RunDeps {
  fetchText: (url: string) => Promise<string>;
  fetchBytes: (url: string) => Promise<Uint8Array>;
  fetchBytesIfPresent: (url: string) => Promise<Uint8Array | null>;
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

async function fetchStartlist(
  race: Race,
  fetchText: RunDeps["fetchText"],
  fetchBytes: RunDeps["fetchBytes"],
  fetchBytesIfPresent: RunDeps["fetchBytesIfPresent"],
): Promise<string[]> {
  if (race.discipline === "cyclocross") {
    if (race.classification === "CM") {
      const candidates = race.startlist_pdf_urls ?? [];
      if (candidates.length === 0) {
        log(
          "fetch_startlist",
          `No CM startlist PDF candidate URLs for ${race.title}`,
        );
        return [];
      }
      for (const pdfUrl of candidates) {
        log("fetch_startlist", `Checking CM startlist PDF. url=${pdfUrl}`);
        const pdfBytes = await fetchBytesIfPresent(pdfUrl);
        if (pdfBytes === null) {
          log("fetch_startlist", `CM startlist PDF not found (404). url=${pdfUrl}`);
          continue;
        }
        log("fetch_startlist", `PDF fetched. size=${pdfBytes.length} bytes`);
        const riders = parseCxParticipantsPdf(pdfBytes);
        log("fetch_startlist", `Riders found: ${riders.length}`);
        return riders;
      }
      log(
        "fetch_startlist",
        `No CM startlist PDF found for ${race.title}; startlist unavailable`,
      );
      return [];
    }

    log("fetch_startlist", `Fetching CX race page. url=${race.edition_url}`);
    const racePageHtml = await fetchText(race.edition_url);
    log("fetch_startlist", `HTML fetched. size=${racePageHtml.length} bytes`);

    const pdfUrl = extractStartlistPdfUrl(racePageHtml);
    if (pdfUrl === null) {
      log(
        "fetch_startlist",
        `No CX startlist PDF link published for ${race.title}`,
      );
      return [];
    }

    log("fetch_startlist", `Fetching CX startlist PDF. url=${pdfUrl}`);
    const pdfBytes = await fetchBytes(pdfUrl);
    log("fetch_startlist", `PDF fetched. size=${pdfBytes.length} bytes`);

    const riders = parseCxParticipantsPdf(pdfBytes);
    log("fetch_startlist", `Riders found: ${riders.length}`);
    return riders;
  }

  const startlistUrl = `${race.edition_url}startlist/`;
  log("fetch_startlist", `Fetching startlist. url=${startlistUrl}`);
  const startlistHtml = await fetchText(startlistUrl);
  log("fetch_startlist", `HTML fetched. size=${startlistHtml.length} bytes`);

  const riders = parseStartlist(startlistHtml);
  log("fetch_startlist", `Riders found: ${riders.length}`);
  return riders;
}

export async function run(overrides: Partial<RunDeps> = {}): Promise<Output> {
  const fetchText = overrides.fetchText ?? defaultFetchText;
  const fetchBytes = overrides.fetchBytes ?? defaultFetchBytes;
  const fetchBytesIfPresent =
    overrides.fetchBytesIfPresent ?? defaultFetchBytesIfPresent;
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

  const roadRaces = parseRacesPage(racesHtml);
  log("fetch_races", `Parsed ${roadRaces.length} upcoming/ongoing UWT races`);

  log(
    "fetch_cx",
    `Fetching CX World Cup calendar. today=${today} url=${WC_CALENDAR_URL}`,
  );
  const wcHtml = await fetchText(WC_CALENDAR_URL);
  log("fetch_cx", `WC calendar HTML fetched. size=${wcHtml.length} bytes`);
  const wcRaces = parseWorldCupCalendarPage(wcHtml, today);
  log("fetch_cx", `Parsed ${wcRaces.length} upcoming CDM World Cup races`);

  const cmRaces: Race[] = [];
  const targetYear = uciWorldsTargetYear(today);
  log(
    "fetch_cx",
    `Fetching UCI CX discipline page. target_year=${targetYear} url=${UCI_CX_DISCIPLINE_URL}`,
  );
  const disciplineHtml = await fetchText(UCI_CX_DISCIPLINE_URL);
  log(
    "fetch_cx",
    `UCI discipline HTML fetched. size=${disciplineHtml.length} bytes`,
  );
  const hubUrl = findUciWorldsHubUrl(disciplineHtml, targetYear);
  if (hubUrl === null) {
    log(
      "fetch_cx",
      `No UCI World Championships hub found for ${targetYear}; no CM races this run`,
    );
  } else {
    log("fetch_cx", `Fetching UCI Worlds hub. url=${hubUrl}`);
    const hubHtml = await fetchText(hubUrl);
    log("fetch_cx", `UCI Worlds hub HTML fetched. size=${hubHtml.length} bytes`);
    const hub = parseUciWorldsHubPage(hubHtml);
    log(
      "fetch_cx",
      `UCI Worlds hub parsed. details_url=${hub.detailsUrl} city=${hub.city ?? "unknown"}`,
    );

    log("fetch_cx", `Fetching UCI Worlds detail. url=${hub.detailsUrl}`);
    const detailHtml = await fetchText(hub.detailsUrl);
    log(
      "fetch_cx",
      `UCI Worlds detail HTML fetched. size=${detailHtml.length} bytes`,
    );
    const cmRace = parseUciWorldsDetailPage(detailHtml, {
      detailsUrl: hub.detailsUrl,
      city: hub.city,
    });
    if (cmRace.date > today) {
      cmRaces.push(cmRace);
      log(
        "fetch_cx",
        `Parsed CM race: ${cmRace.title} date=${cmRace.date} startlist_candidates=${cmRace.startlist_pdf_urls?.length ?? 0}`,
      );
    } else {
      log(
        "fetch_cx",
        `CM race ${cmRace.title} date=${cmRace.date} is not after today=${today}; excluding`,
      );
    }
  }

  const cxRaces = [...wcRaces, ...cmRaces].sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? -1 : 1;
    }
    return 0;
  });
  log("fetch_cx", `Parsed ${cxRaces.length} upcoming CDM/CM CX races`);

  const races = [...roadRaces, ...cxRaces].sort((a, b) => {
    if (a.date !== b.date) {
      return a.date < b.date ? -1 : 1;
    }
    return 0;
  });
  log(
    "find_next_race",
    `Merged races. total=${races.length} road=${roadRaces.length} cyclocross=${cxRaces.length}`,
  );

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
    log(
      "find_next_race",
      `Processing race: ${race.title} (${race.date}) discipline=${race.discipline} url=${race.edition_url}`,
    );
    const startlist = await fetchStartlist(
      race,
      fetchText,
      fetchBytes,
      fetchBytesIfPresent,
    );

    let status: StartlistStatus;
    let matchedRiders: string[] = [];
    if (startlist.length === 0) {
      status = "unavailable";
    } else {
      matchedRiders = matchRiders(watchlist, startlist);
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
