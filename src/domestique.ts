import type { Race } from "./types.js";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumberOrNull(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function requireString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Find `var <varName> = { ... }` and return the balanced object literal.
 * Returns undefined when the marker is not present at all.
 */
function extractLiteral(html: string, varName: string): string | undefined {
  const pattern = new RegExp(`var\\s+${escapeRegExp(varName)}\\s*=\\s*`);
  const match = pattern.exec(html);
  if (!match) {
    return undefined;
  }

  const start = match.index + match[0].length;
  if (html[start] !== "{") {
    throw new Error(
      `Embedded variable "${varName}" is not a JSON object literal`,
    );
  }

  let depth = 0;
  let inString: string | null = null;
  let escaped = false;

  for (let i = start; i < html.length; i++) {
    const char = html[i];
    if (inString !== null) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === inString) {
        inString = null;
      }
      continue;
    }

    if (char === '"' || char === "'") {
      inString = char;
    } else if (char === "{") {
      depth++;
    } else if (char === "}") {
      depth--;
      if (depth === 0) {
        return html.slice(start, i + 1);
      }
    }
  }

  throw new Error(
    `Unterminated JSON object literal for embedded variable "${varName}"`,
  );
}

function parseLiteral(literal: string, varName: string): unknown {
  try {
    return JSON.parse(literal);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid JSON in embedded variable "${varName}": ${message}`);
  }
}

export function extractEmbeddedJson(html: string, varName: string): unknown {
  const literal = extractLiteral(html, varName);
  if (literal === undefined) {
    throw new Error(`Embedded variable "${varName}" not found in HTML`);
  }
  return parseLiteral(literal, varName);
}

export function parseRacesPage(html: string): Race[] {
  const calendarValue = extractEmbeddedJson(html, "race_calendar");
  if (!isRecord(calendarValue)) {
    throw new Error('Embedded variable "race_calendar" is not an object');
  }

  let matchcenter: JsonRecord = {};
  const matchcenterLiteral = extractLiteral(html, "matchcenter");
  if (matchcenterLiteral !== undefined) {
    const parsed = parseLiteral(matchcenterLiteral, "matchcenter");
    if (isRecord(parsed)) {
      matchcenter = parsed;
    }
  }

  const stagesByUrl = new Map<string, JsonRecord>();
  const stages = Array.isArray(matchcenter.stages) ? matchcenter.stages : [];
  for (const stage of stages) {
    if (!isRecord(stage)) continue;
    const edition = isRecord(stage.edition) ? stage.edition : null;
    const url = edition && typeof edition.url === "string" ? edition.url : null;
    if (url !== null) {
      stagesByUrl.set(url, stage);
    }
  }

  const stageUrlMap = isRecord(matchcenter.stageUrlMap)
    ? matchcenter.stageUrlMap
    : null;

  const races: Race[] = [];
  for (const value of Object.values(calendarValue)) {
    if (!isRecord(value)) continue;
    if (value.category !== "1.UWT" && value.category !== "2.UWT") continue;
    if (value.state !== "upcoming" && value.state !== "ongoing") continue;

    const date = requireString(value.dateStart);
    const editionUrl = requireString(value.url);
    const country = isRecord(value.country)
      ? requireString(value.country.full)
      : "";

    const stage = stagesByUrl.get(editionUrl);
    let timeStart: string | null = null;
    let timeEnd: string | null = null;
    let distance: number | null = null;
    let locationStart: string | null = null;
    let locationEnd: string | null = null;
    let stageType: string | null = null;
    let stageNumber: number | null = null;
    let totalStages: number | null = null;

    if (stage !== undefined) {
      const time = isRecord(stage.time) ? stage.time : null;
      const location = Array.isArray(stage.location) ? stage.location : [];
      const race = isRecord(stage.race) ? stage.race : null;

      timeStart = asStringOrNull(time?.start);
      timeEnd = asStringOrNull(time?.end);
      distance = asNumberOrNull(stage.distance);
      locationStart = asStringOrNull(location[0]);
      locationEnd = asStringOrNull(location[1]);
      stageType = asStringOrNull(stage.stageType);
      stageNumber = asNumberOrNull(stage.stageNumber);

      let total = 0;
      const raceId = race?.raceId;
      if (stageUrlMap !== null && raceId !== undefined && raceId !== null) {
        const stagesForRace = stageUrlMap[String(raceId)];
        if (Array.isArray(stagesForRace)) {
          total = stagesForRace.length;
        }
      }
      totalStages = total;
    }

    races.push({
      date,
      title: requireString(value.title),
      edition_url: editionUrl,
      country,
      time_start: timeStart,
      time_end: timeEnd,
      distance,
      location_start: locationStart,
      location_end: locationEnd,
      stage_type: stageType,
      stage_number: stageNumber,
      total_stages: totalStages,
      state: requireString(value.state),
      discipline: "road",
      classification: null,
      source_id: null,
    });
  }

  races.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return races;
}

export function parseStartlist(html: string): string[] {
  const literal = extractLiteral(html, "edition_data");
  if (literal === undefined) {
    return [];
  }

  const data = parseLiteral(literal, "edition_data");
  if (!isRecord(data)) {
    return [];
  }

  const startList = data.startList;
  if (!Array.isArray(startList) || startList.length === 0) {
    return [];
  }

  const riders: string[] = [];
  for (const team of startList) {
    if (!isRecord(team) || !Array.isArray(team.riders)) continue;
    for (const rider of team.riders) {
      if (isRecord(rider) && typeof rider.title === "string") {
        riders.push(rider.title);
      }
    }
  }
  return riders;
}
