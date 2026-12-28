import type { Race } from "./types.js";

const CX_ORIGIN = "https://cyclocross24.com";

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

// Fallbacks for rows where the flag image lacks a usable alt text.
const COUNTRY_BY_CODE: Record<string, string> = {
  AD: "Andorra",
  AL: "Albania",
  AM: "Armenia",
  AR: "Argentina",
  AT: "Austria",
  AU: "Australia",
  AZ: "Azerbaijan",
  BA: "Bosnia and Herzegovina",
  BE: "Belgium",
  BG: "Bulgaria",
  BM: "Bermuda",
  BO: "Bolivia",
  BR: "Brazil",
  BY: "Belarus",
  CA: "Canada",
  CH: "Switzerland",
  CL: "Chile",
  CN: "China",
  CO: "Colombia",
  CR: "Costa Rica",
  CY: "Cyprus",
  CZ: "Czech Republic",
  DE: "Germany",
  DK: "Denmark",
  EC: "Ecuador",
  EE: "Estonia",
  ES: "Spain",
  FI: "Finland",
  FR: "France",
  GB: "Great Britain",
  GE: "Georgia",
  GR: "Greece",
  HK: "Hong Kong",
  HR: "Croatia",
  HU: "Hungary",
  ID: "Indonesia",
  IE: "Ireland",
  IL: "Israel",
  IS: "Iceland",
  IT: "Italy",
  JP: "Japan",
  KZ: "Kazakhstan",
  KR: "South Korea",
  KY: "Cayman Islands",
  LT: "Lithuania",
  LU: "Luxembourg",
  LV: "Latvia",
  MC: "Monaco",
  MD: "Moldova",
  ME: "Montenegro",
  MK: "North Macedonia",
  MT: "Malta",
  MX: "Mexico",
  MY: "Malaysia",
  NL: "Netherlands",
  NO: "Norway",
  NZ: "New Zealand",
  PE: "Peru",
  PH: "Philippines",
  PL: "Poland",
  PR: "Puerto Rico",
  PT: "Portugal",
  PY: "Paraguay",
  RO: "Romania",
  RS: "Serbia",
  RU: "Russia",
  SE: "Sweden",
  SG: "Singapore",
  SI: "Slovenia",
  SK: "Slovakia",
  SM: "San Marino",
  TH: "Thailand",
  TR: "Turkey",
  TW: "Taiwan",
  UA: "Ukraine",
  US: "United States",
  UY: "Uruguay",
  UZ: "Uzbekistan",
  VE: "Venezuela",
  ZA: "South Africa",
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

function decodeText(value: string): string {
  return stripTags(value).replace(/\s+/g, " ").trim();
}

function findTitleAndStart(rowHtml: string): { title: string; tagStart: number } | null {
  for (const tag of openingTags(rowHtml)) {
    if (!hasClass(tag.attrs, "cx-cal-truncate")) {
      continue;
    }
    const closePattern = new RegExp(`</${escapeRegExp(tag.name)}\\s*>`, "i");
    const rest = rowHtml.slice(tag.end);
    const closeMatch = closePattern.exec(rest);
    const inner = closeMatch ? rest.slice(0, closeMatch.index) : rest;
    const title = decodeText(inner);
    return title === "" ? null : { title, tagStart: tag.start };
  }
  return null;
}

function extractRaceUrl(rowHtml: string, truncateStart: number): string | null {
  let href: string | null = null;

  // The calendar's race link is the anchor wrapping `.cx-cal-truncate`.
  const before = rowHtml.slice(0, truncateStart);
  const anchorsBefore = [...before.matchAll(/<a\b([^>]*)>/gi)];
  if (anchorsBefore.length > 0) {
    href = getAttr(anchorsBefore[anchorsBefore.length - 1][1], "href");
  }

  if (href === null) {
    // Fallback: any non-numeric `/race/<slug>/` link in the row.
    for (const match of rowHtml.matchAll(/<a\b([^>]*)>/gi)) {
      const candidate = getAttr(match[1], "href");
      if (
        candidate !== null &&
        /\/race\/[^/"'\s?#]+\/?$/.test(candidate) &&
        !/\/race\/\d+\/?$/.test(candidate)
      ) {
        href = candidate;
        break;
      }
    }
  }

  if (href === null) {
    return null;
  }

  const slugMatch = /(?:https?:\/\/(?:www\.)?cyclocross24\.com)?\/?race\/([^/"'\s?#]+)\/?/i.exec(
    href,
  );
  if (!slugMatch) {
    return null;
  }
  return `${CX_ORIGIN}/race/${slugMatch[1]}/`;
}

function extractSourceId(rowHtml: string): string | null {
  for (const tag of openingTags(rowHtml)) {
    if (!hasClass(tag.attrs, "cx-cal-winner")) {
      continue;
    }
    const raceId = getAttr(tag.attrs, "data-race");
    if (raceId !== null && raceId.trim() !== "") {
      return raceId.trim();
    }
    return null;
  }
  return null;
}

function extractCountry(rowHtml: string, rowAttrs: string): string {
  for (const tag of openingTags(rowHtml)) {
    if (tag.name !== "img" || !hasClass(tag.attrs, "flag")) {
      continue;
    }
    const alt = getAttr(tag.attrs, "alt");
    if (alt !== null && alt.trim() !== "") {
      return decodeText(alt);
    }
  }

  const code = getAttr(rowAttrs, "data-race-country")?.trim().toUpperCase();
  if (code !== undefined && code !== "") {
    return COUNTRY_BY_CODE[code] ?? code;
  }
  return "";
}

function extractDate(rowHtml: string): string | null {
  for (const tag of openingTags(rowHtml)) {
    if (tag.name !== "time") {
      continue;
    }
    const datetime = getAttr(tag.attrs, "datetime")?.trim();
    if (datetime !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(datetime)) {
      return datetime;
    }
  }
  return null;
}

function isCancelledRow(rowHtml: string): boolean {
  const classPattern = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const match of rowHtml.matchAll(classPattern)) {
    const tokens = (match[1] ?? match[2] ?? "").toLowerCase().split(/\s+/);
    if (
      tokens.some(
        (token) =>
          token === "linethrough" ||
          token === "cx-cal-cancel" ||
          token === "cancelled" ||
          token === "canceled" ||
          token === "cx-cal-row-cancelled" ||
          token === "cx-cal-row-canceled",
      )
    ) {
      return true;
    }
  }

  if (/\bdata-cancelled\s*=\s*(?:"(?:true|1|cancelled)"|'(?:true|1|cancelled)')/i.test(rowHtml)) {
    return true;
  }

  if (/\bEventCancelled\b/.test(rowHtml)) {
    return true;
  }

  return /\bcancell?ed\b/i.test(stripTags(rowHtml));
}

/**
 * Parse cyclocross24 /calendar/ HTML, returning upcoming (date > today) non-cancelled CDM/CM Men Elite races.
 */
export function parseCxCalendarPage(html: string, today: string): Race[] {
  const races: Array<{ race: Race; index: number }> = [];
  // Rows sit inside an outer `<li class='cx-cal-block'>`, so match each `<li>`
  // opening tag and scan to its own closing `</li>` rather than using a
  // non-greedy `<li>...</li>` regex (which would swallow the first row in a block).
  const liPattern = /<li\b([^>]*)>/gi;
  let rowIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = liPattern.exec(html)) !== null) {
    const rowAttrs = match[1];
    if (!hasClass(rowAttrs, "cx-cal-row")) {
      continue;
    }

    const contentStart = match.index + match[0].length;
    const closeIndex = html.indexOf("</li>", contentStart);
    if (closeIndex === -1) {
      continue;
    }
    liPattern.lastIndex = closeIndex + "</li>".length;

    const rowInner = html.slice(contentStart, closeIndex);
    const rowHtml = `<li${rowAttrs}>${rowInner}</li>`;

    const rawClass = getAttr(rowAttrs, "data-race-class")?.trim().toUpperCase();
    if (rawClass !== "CDM" && rawClass !== "CM") {
      continue;
    }

    if (isCancelledRow(rowHtml)) {
      continue;
    }

    const date = extractDate(rowInner);
    if (date === null || date <= today) {
      continue;
    }

    const titleInfo = findTitleAndStart(rowInner);
    if (titleInfo === null) {
      continue;
    }

    const editionUrl = extractRaceUrl(rowInner, titleInfo.tagStart);
    if (editionUrl === null) {
      continue;
    }

    races.push({
      index: rowIndex++,
      race: {
        date,
        title: titleInfo.title,
        edition_url: editionUrl,
        country: extractCountry(rowInner, rowAttrs),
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
        classification: rawClass,
        source_id: extractSourceId(rowInner),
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
