import type { Race } from "./types.js";

const WC_ORIGIN = "https://www.ucicyclocrossworldcup.com";
const UCI_ORIGIN = "https://www.uci.org";
const CHRONORACE_BASE =
  "https://chronorace.blob.core.windows.net/webresources";

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  copy: "\u00a9",
  deg: "\u00b0",
  gt: ">",
  hellip: "\u2026",
  ldquo: "\u201c",
  lsquo: "\u2018",
  lt: "<",
  mdash: "\u2014",
  nbsp: " ",
  ndash: "\u2013",
  quot: '"',
  rdquo: "\u201d",
  reg: "\u00ae",
  rsquo: "\u2019",
  // Common accented Latin letters that appear in race/venue names.
  aacute: "\u00e1",
  acirc: "\u00e2",
  agrave: "\u00e0",
  aring: "\u00e5",
  atilde: "\u00e3",
  auml: "\u00e4",
  ccedil: "\u00e7",
  eacute: "\u00e9",
  ecirc: "\u00ea",
  egrave: "\u00e8",
  euml: "\u00eb",
  iacute: "\u00ed",
  icirc: "\u00ee",
  igrave: "\u00ec",
  iuml: "\u00ef",
  ntilde: "\u00f1",
  oacute: "\u00f3",
  ocirc: "\u00f4",
  ograve: "\u00f2",
  oslash: "\u00f8",
  otilde: "\u00f5",
  ouml: "\u00f6",
  szlig: "\u00df",
  uacute: "\u00fa",
  ucirc: "\u00fb",
  ugrave: "\u00f9",
  uuml: "\u00fc",
  yacute: "\u00fd",
  yuml: "\u00ff",
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function decodeHtmlEntities(value: string): string {
  return value.replace(
    /&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g,
    (entity, body: string) => {
      if (body.startsWith("#x") || body.startsWith("#X")) {
        const code = Number.parseInt(body.slice(2), 16);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : entity;
      }
      if (body.startsWith("#")) {
        const code = Number.parseInt(body.slice(1), 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : entity;
      }
      return NAMED_ENTITIES[body.toLowerCase()] ?? entity;
    },
  );
}

function stripTags(value: string): string {
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, " "));
}

function decodeText(value: string): string {
  return stripTags(value).replace(/\s+/g, " ").trim();
}

function getAttr(attrs: string, name: string): string | null {
  const pattern = new RegExp(
    `(?:^|\\s)${escapeRegExp(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    "i",
  );
  const match = pattern.exec(attrs);
  if (!match) {
    return null;
  }
  return decodeHtmlEntities(match[1] ?? match[2] ?? "");
}

function hasClass(attrs: string, className: string): boolean {
  const classValue = getAttr(attrs, "class");
  if (classValue === null) {
    return false;
  }
  return classValue.split(/\s+/).includes(className);
}

interface OpeningTag {
  name: string;
  attrs: string;
  start: number;
  end: number;
}

function* openingTags(html: string): Generator<OpeningTag> {
  const pattern = /<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    yield {
      name: match[1].toLowerCase(),
      attrs: match[2],
      start: match.index,
      end: match.index + match[0].length,
    };
  }
}

function findDivBlockEnd(html: string, openTagEnd: number): number {
  let depth = 1;
  const tagRe = /<(\/?)div\b[^>]*>/gi;
  tagRe.lastIndex = openTagEnd;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(html)) !== null) {
    if (match[1] === "/") {
      depth--;
      if (depth === 0) {
        return tagRe.lastIndex;
      }
    } else {
      depth++;
    }
  }
  return html.length;
}

function extractElementInnerByClass(
  html: string,
  className: string,
): string | null {
  for (const tag of openingTags(html)) {
    if (!hasClass(tag.attrs, className)) {
      continue;
    }
    const closePattern = new RegExp(`</${escapeRegExp(tag.name)}\\s*>`, "i");
    const rest = html.slice(tag.end);
    const closeMatch = closePattern.exec(rest);
    if (!closeMatch) {
      return rest;
    }
    return rest.slice(0, closeMatch.index);
  }
  return null;
}

function parseWorldCupDate(value: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = 2000 + Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function normalizeWorldCupRaceUrl(href: string): string | null {
  let value = href.trim();
  if (value === "") {
    return null;
  }
  if (value.startsWith("//")) {
    value = `https:${value}`;
  } else if (value.startsWith("/")) {
    value = `${WC_ORIGIN}${value}`;
  }
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (host !== "www.ucicyclocrossworldcup.com" && host !== "ucicyclocrossworldcup.com") {
      return null;
    }
    if (!/^\/en\/calendar\/[^/]+\/[^/]+\/?$/.test(url.pathname)) {
      return null;
    }
    return `${WC_ORIGIN}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

function extractRaceUrl(cardHtml: string): string | null {
  for (const tag of openingTags(cardHtml)) {
    if (tag.name !== "a") {
      continue;
    }
    const href = getAttr(tag.attrs, "href");
    if (href === null) {
      continue;
    }
    const raceUrl = normalizeWorldCupRaceUrl(href);
    if (raceUrl !== null) {
      return raceUrl;
    }
  }
  return null;
}

function extractCountry(cardHtml: string): string {
  for (const tag of openingTags(cardHtml)) {
    if (tag.name !== "img" || !hasClass(tag.attrs, "flag")) {
      continue;
    }
    const alt = getAttr(tag.attrs, "alt");
    if (alt !== null && alt.trim() !== "") {
      return decodeText(alt);
    }
  }
  return "";
}

function extractLocation(cardHtml: string): string | null {
  const inner = extractElementInnerByClass(
    cardHtml,
    "competition-block-location",
  );
  if (inner === null) {
    return null;
  }
  const match = /<(h[1-6]|p)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(inner);
  if (!match) {
    return null;
  }
  const location = decodeText(match[2]);
  return location === "" ? null : location;
}

function isCancelledCard(attrs: string, cardHtml: string): boolean {
  const classValue = getAttr(attrs, "class") ?? "";
  if (/\bcancel/i.test(classValue)) {
    return true;
  }
  if (/\bdata-cancell?ed\b/i.test(attrs)) {
    return true;
  }
  return /\bcancell?ed\b/i.test(decodeText(cardHtml));
}

interface CompetitionCard {
  attrs: string;
  html: string;
}

function extractCompetitionCards(html: string): CompetitionCard[] {
  const cards: CompetitionCard[] = [];
  let skipUntil = -1;
  for (const tag of openingTags(html)) {
    if (tag.start < skipUntil) {
      continue;
    }
    if (tag.name !== "div" || !hasClass(tag.attrs, "competition-block")) {
      continue;
    }
    const end = findDivBlockEnd(html, tag.end);
    cards.push({ attrs: tag.attrs, html: html.slice(tag.start, end) });
    skipUntil = end;
  }
  return cards;
}

/**
 * Parse https://www.ucicyclocrossworldcup.com/en/calendar HTML into upcoming
 * (date > today) UCI World Cup (CDM) races, deduplicated by official race page URL.
 */
export function parseWorldCupCalendarPage(html: string, today: string): Race[] {
  const races: Array<{ race: Race; index: number }> = [];
  const seenUrls = new Set<string>();
  let index = 0;

  for (const card of extractCompetitionCards(html)) {
    if (isCancelledCard(card.attrs, card.html)) {
      continue;
    }

    const dateInner = extractElementInnerByClass(
      card.html,
      "competition-block-date",
    );
    if (dateInner === null) {
      continue;
    }
    const date = parseWorldCupDate(decodeText(dateInner));
    if (date === null || date <= today) {
      continue;
    }

    const location = extractLocation(card.html);
    const editionUrl = extractRaceUrl(card.html);
    if (location === null || editionUrl === null || seenUrls.has(editionUrl)) {
      continue;
    }
    seenUrls.add(editionUrl);

    races.push({
      index: index++,
      race: {
        date,
        title: `UCI World Cup ${location}`,
        edition_url: editionUrl,
        country: extractCountry(card.html),
        time_start: null,
        time_end: null,
        distance: null,
        location_start: null,
        location_end: null,
        stage_type: null,
        stage_number: null,
        total_stages: null,
        state: "upcoming",
        discipline: "cyclocross",
        classification: "CDM",
        source_id: null,
      },
    });
  }

  races.sort((a, b) => {
    if (a.race.date !== b.race.date) {
      return a.race.date < b.race.date ? -1 : 1;
    }
    return a.index - b.index;
  });

  return races.map((entry) => entry.race);
}

/**
 * Target UCI Cyclo-cross World Championships year for a run date: the current
 * year in Jan/Feb (the championships are held in late January/early February),
 * otherwise the following year.
 */
export function uciWorldsTargetYear(today: string): number {
  const year = Number.parseInt(today.slice(0, 4), 10);
  const month = Number.parseInt(today.slice(5, 7), 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(today) ||
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  ) {
    throw new Error(`Invalid date for UCI Worlds target year: ${today}`);
  }
  return month <= 2 ? year : year + 1;
}

/**
 * Find the UCI competition hub URL for the given World Championships year in
 * the UCI cyclo-cross discipline page HTML. Returns null when not announced.
 */
export function findUciWorldsHubUrl(
  html: string,
  targetYear: number,
): string | null {
  const pattern = new RegExp(
    `/competition-hub/${targetYear}-uci-cyclo-cross-world-championships/[A-Za-z0-9_-]+`,
    "i",
  );
  const match = pattern.exec(html);
  if (!match) {
    return null;
  }
  return `${UCI_ORIGIN}${match[0]}`;
}

export interface UciWorldsHub {
  detailsUrl: string;
  city: string | null;
}

function extractCityFromDescription(description: string): string | null {
  const parts = description
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
  if (parts.length < 3) {
    return null;
  }
  return parts[parts.length - 2];
}

/** Parse the UCI World Championships competition hub page for detail link and host city. */
export function parseUciWorldsHubPage(html: string): UciWorldsHub {
  const detailsMatch = /\/competition-details\/\d{4}\/CRO\/\d+/.exec(html);
  if (!detailsMatch) {
    throw new Error(
      "UCI Worlds hub: competition-details link not found",
    );
  }
  const detailsUrl = new URL(detailsMatch[0], UCI_ORIGIN).toString();

  let city: string | null = null;
  for (const tag of openingTags(html)) {
    if (tag.name !== "meta") {
      continue;
    }
    const name = getAttr(tag.attrs, "name");
    if (name === null || name.toLowerCase() !== "description") {
      continue;
    }
    const content = getAttr(tag.attrs, "content");
    if (content !== null) {
      city = extractCityFromDescription(content);
    }
    break;
  }

  return { detailsUrl, city };
}

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

/** Parse a UCI schedule date such as "31 Jan 2027" into ISO YYYY-MM-DD. */
export function parseUciScheduleDate(value: string): string {
  const normalized = value.trim().replace(/\s+/g, " ");
  const match = /^(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})$/.exec(normalized);
  if (!match) {
    throw new Error(`Invalid UCI schedule date: ${value}`);
  }
  const day = Number(match[1]);
  const month = MONTHS[match[2].toLowerCase()];
  const year = Number(match[3]);
  if (month === undefined) {
    throw new Error(`Invalid UCI schedule date: ${value}`);
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`Invalid UCI schedule date: ${value}`);
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export interface CxWorldsStartlistInput {
  /** First day of the championships, ISO YYYY-MM-DD (folder YYYYMMDD_cro). */
  eventStartDate: string;
  city?: string | null;
  venue?: string | null;
}

const PLACE_ALIAS_CODES: Record<string, string[]> = {
  ostend: ["oos"],
  oostende: ["ost"],
};

function normalizePlace(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function toThreeLetterCode(value: string | null | undefined): string | null {
  const normalized = normalizePlace(value);
  if (normalized.length < 3) {
    return null;
  }
  return normalized.slice(0, 3);
}

/**
 * Generate best-effort official ChronoRace blob PDF candidate URLs for the UCI
 * Cyclo-cross World Championships Men Elite startlist.
 *
 * Observed convention: webresources/<first-day YYYYMMDD>_cro/<city3>_cro_me_31_startlist.pdf
 * (e.g. .../20260130_cro/hul_cro_me_31_startlist.pdf for Hulst 2026).
 */
export function generateWorldsStartlistPdfUrls(
  input: CxWorldsStartlistInput,
): string[] {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.eventStartDate.trim());
  if (!dateMatch) {
    throw new Error(
      `Invalid World Championships start date: ${input.eventStartDate}`,
    );
  }
  const [year, month, day] = dateMatch.slice(1).map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(
      `Invalid World Championships start date: ${input.eventStartDate}`,
    );
  }

  const folder = `${dateMatch[1]}${dateMatch[2]}${dateMatch[3]}_cro`;
  const codes: string[] = [];
  const addCode = (code: string | null): void => {
    if (code !== null && !codes.includes(code)) {
      codes.push(code);
    }
  };

  addCode(toThreeLetterCode(input.city));
  const cityKey = normalizePlace(input.city);
  for (const alias of PLACE_ALIAS_CODES[cityKey] ?? []) {
    addCode(alias);
  }
  addCode(toThreeLetterCode(input.venue));

  const urls: string[] = [];
  const filenames = [
    "me_31_startlist.pdf",
    "me_startlist.pdf",
    "entries.pdf",
  ];
  for (const code of codes) {
    for (const filename of filenames) {
      urls.push(`${CHRONORACE_BASE}/${folder}/${code}_cro_${filename}`);
    }
  }
  return urls;
}

export interface UciWorldsDetailOptions {
  detailsUrl: string;
  city: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMenElite(value: string): boolean {
  return /^men\s+elite$/i.test(value.trim());
}

/**
 * Parse the UCI competition detail page HTML for the World Championships and
 * return a CM Race (Men Elite race day, with Worlds startlist PDF candidates).
 */
export function parseUciWorldsDetailPage(
  html: string,
  options: UciWorldsDetailOptions,
): Race {
  let propsValue: string | null = null;
  for (const tag of openingTags(html)) {
    if (
      tag.name === "div" &&
      getAttr(tag.attrs, "data-component") === "CompetitionDetailsModule"
    ) {
      propsValue = getAttr(tag.attrs, "data-props");
      break;
    }
  }
  if (propsValue === null) {
    throw new Error(
      "UCI Worlds detail: CompetitionDetailsModule data-props not found",
    );
  }

  let data: unknown;
  try {
    data = JSON.parse(propsValue);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `UCI Worlds detail: invalid CompetitionDetailsModule JSON: ${message}`,
      { cause: error },
    );
  }
  if (!isRecord(data)) {
    throw new Error("UCI Worlds detail: CompetitionDetailsModule is not an object");
  }

  const details = data.competitionDetails;
  if (!isRecord(details)) {
    throw new Error("UCI Worlds detail: competitionDetails missing");
  }
  const name = typeof details.name === "string" ? details.name.trim() : "";
  if (name === "") {
    throw new Error("UCI Worlds detail: competitionDetails.name missing");
  }
  const country =
    typeof details.country === "string" ? details.country.trim() : "";
  if (country === "") {
    throw new Error("UCI Worlds detail: competitionDetails.country missing");
  }
  const venue =
    typeof details.venue === "string" && details.venue.trim() !== ""
      ? details.venue.trim()
      : null;

  const schedule = data.schedule;
  if (!isRecord(schedule) || !Array.isArray(schedule.items)) {
    throw new Error("UCI Worlds detail: schedule.items missing");
  }
  const items = schedule.items;
  if (items.length === 0) {
    throw new Error("UCI Worlds detail: schedule is empty");
  }

  let eventStartDate: string | null = null;
  let menEliteDate: string | null = null;
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    if (!isRecord(item) || typeof item.date !== "string") {
      throw new Error("UCI Worlds detail: malformed schedule item");
    }
    const date = parseUciScheduleDate(item.date);
    if (index === 0) {
      eventStartDate = date;
    }
    if (!Array.isArray(item.races)) {
      throw new Error("UCI Worlds detail: schedule item races missing");
    }
    for (const entry of item.races) {
      if (!isRecord(entry)) {
        throw new Error("UCI Worlds detail: malformed schedule race");
      }
      const raceName =
        typeof entry.raceName === "string" ? entry.raceName : "";
      const category =
        typeof entry.category === "string" ? entry.category : "";
      if (
        menEliteDate === null &&
        (isMenElite(raceName) || isMenElite(category))
      ) {
        menEliteDate = date;
      }
    }
  }

  if (eventStartDate === null || menEliteDate === null) {
    throw new Error(
      "UCI Worlds detail: Men Elite race not found in schedule",
    );
  }

  return {
    date: menEliteDate,
    title: name,
    edition_url: options.detailsUrl,
    country,
    time_start: null,
    time_end: null,
    distance: null,
    location_start: null,
    location_end: null,
    stage_type: null,
    stage_number: null,
    total_stages: null,
    state: "upcoming",
    discipline: "cyclocross",
    classification: "CM",
    source_id: null,
    startlist_pdf_urls: generateWorldsStartlistPdfUrls({
      eventStartDate,
      city: options.city,
      venue,
    }),
  };
}
