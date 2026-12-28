const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
};

function decodeBasicEntities(value: string): string {
  return value.replace(
    /&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (entity, body: string) => {
      if (body.startsWith("#x") || body.startsWith("#X")) {
        const code = Number.parseInt(body.slice(2), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
      }
      if (body.startsWith("#")) {
        const code = Number.parseInt(body.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
      }
      return NAMED_ENTITIES[body.toLowerCase()] ?? entity;
    },
  );
}

/**
 * Normalize a rider name for order-, case-, diacritic- and punctuation-insensitive comparison.
 * Handles `LAST First` vs `First Last`, particles, leading bib numbers and trailing `(Country)`.
 */
export function normalizeRiderName(raw: string): string {
  let value = decodeBasicEntities(raw).trim();

  // Optional leading bib number, e.g. "2 Tibor Del Grosso" or "2. Tibor Del Grosso".
  value = value.replace(/^\d+\s*[.):-]?\s+/, "");

  // Optional trailing country in parentheses, e.g. "Tibor Del Grosso (Netherlands)".
  value = value.replace(/\s*\([^()]*\)\s*$/, "");

  value = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  // Letters that do not decompose under NFD.
  value = value
    .replace(/ß/g, "ss")
    .replace(/æ/g, "ae")
    .replace(/œ/g, "oe")
    .replace(/ø/g, "o")
    .replace(/ł/g, "l")
    .replace(/đ|ð/g, "d")
    .replace(/þ/g, "th");

  value = value.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (value === "" || !/\p{L}/u.test(value)) {
    return "";
  }

  return value.split(/\s+/).sort().join(" ");
}

/** Return watchlist entries whose normalized name appears in the startlist, in watchlist order. */
export function matchRiders(watchlist: string[], startlist: string[]): string[] {
  const startlistNames = new Set<string>();
  for (const name of startlist) {
    const normalized = normalizeRiderName(name);
    if (normalized !== "") {
      startlistNames.add(normalized);
    }
  }

  return watchlist.filter((name) => {
    const normalized = normalizeRiderName(name);
    return normalized !== "" && startlistNames.has(normalized);
  });
}
