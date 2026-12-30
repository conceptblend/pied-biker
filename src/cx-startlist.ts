import { extractPdfPages, type PdfPage, type PdfTextChunk } from "./pdf.js";

const PDF_URL_ENTITY_RE = /&(?:amp|#38|#x26);/gi;

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(PDF_URL_ENTITY_RE, "&");
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, " "));
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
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
        return match.index;
      }
    } else {
      depth++;
    }
  }
  return html.length;
}

function findProgrammeEventsEnd(html: string, markerStart: number): number | null {
  const openRe =
    /<div\b[^>]*class\s*=\s*(?:"[^"]*\bnext-race-programma-events\b[^"]*"|'[^']*\bnext-race-programma-events\b[^']*')[^>]*>/gi;
  let containerStart: number | null = null;
  let containerOpenEnd = 0;
  let match: RegExpExecArray | null;
  while ((match = openRe.exec(html)) !== null) {
    if (match.index >= markerStart) {
      break;
    }
    containerStart = match.index;
    containerOpenEnd = match.index + match[0].length;
  }
  if (containerStart === null) {
    return null;
  }
  return findDivBlockEnd(html, containerOpenEnd);
}

/**
 * Return the official Men Elite startlist PDF URL from a UCI World Cup race
 * page, or null when no participants PDF has been published yet.
 */
export function extractStartlistPdfUrl(racePageHtml: string): string | null {
  const titleRe =
    /<p\b[^>]*class\s*=\s*(?:"[^"]*\bnext-race-programma-title\b[^"]*"|'[^']*\bnext-race-programma-title\b[^']*')[^>]*>([\s\S]*?)<\/p>/gi;
  const titles = [...racePageHtml.matchAll(titleRe)];

  let target: RegExpExecArray | null = null;
  for (const match of titles) {
    const title = normalizeWhitespace(stripTags(match[1]));
    if (/^Men\s+Elite$/i.test(title)) {
      target = match;
      break;
    }
  }
  if (target === null) return null;

  const sectionStart = (target.index ?? 0) + target[0].length;
  const nextTitle = titles.find(
    (match) => (match.index ?? 0) > (target.index ?? 0),
  );
  let sectionEnd =
    nextTitle !== undefined
      ? (nextTitle.index ?? racePageHtml.length)
      : racePageHtml.length;
  const programmeEnd = findProgrammeEventsEnd(
    racePageHtml,
    target.index ?? 0,
  );
  if (programmeEnd !== null && programmeEnd >= sectionStart) {
    sectionEnd = Math.min(sectionEnd, programmeEnd);
  }
  const section = racePageHtml.slice(sectionStart, sectionEnd);

  const anchorRe = /<a\b[^>]*>/gi;
  for (const match of section.matchAll(anchorRe)) {
    const hrefMatch = /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(
      match[0],
    );
    if (!hrefMatch) continue;
    let href = decodeHtmlEntities(
      hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? "",
    ).trim();
    if (!/\.pdf(?:[?#]|$)/i.test(href)) continue;
    if (href.startsWith("//")) {
      href = `https:${href}`;
    } else if (href.startsWith("/")) {
      href = `https://www.ucicyclocrossworldcup.com${href}`;
    }
    return href;
  }

  return null;
}

function joinChunks(chunks: PdfTextChunk[]): string {
  if (chunks.length === 0) return "";
  const sorted = [...chunks].sort((a, b) => a.x - b.x);
  let text = "";
  let previousEnd: number | null = null;
  let previousFontSize = 0;

  for (const chunk of sorted) {
    const chunkText = chunk.text;
    if (text.length === 0) {
      text = chunkText;
    } else {
      const previousEndsSpace = /\s$/.test(text);
      const startsSpace = /^\s/.test(chunkText);
      const gap =
        previousEnd === null ? 0 : chunk.x - previousEnd;
      const threshold =
        0.18 * Math.max(previousFontSize, chunk.fontSize, 1);
      if (previousEndsSpace || startsSpace) {
        text += chunkText;
      } else if (gap > threshold) {
        text += ` ${chunkText}`;
      } else {
        text += chunkText;
      }
    }
    if (chunkText.length > 0) {
      previousEnd =
        chunk.width !== 0
          ? chunk.x + chunk.width
          : chunk.x + chunkText.length * chunk.fontSize * 0.5;
      previousFontSize = chunk.fontSize;
    }
  }
  return normalizeWhitespace(text);
}

interface HeaderColumn {
  bibX: number;
  nameX: number;
  natX: number;
  leftBound: number;
  rightBound: number;
}

function clusterHeaderChunks(chunks: PdfTextChunk[]): Array<{
  x: number;
  end: number;
  chunks: PdfTextChunk[];
  text: string;
}> {
  const sorted = [...chunks].sort((a, b) => a.x - b.x);
  const clusters: Array<{
    x: number;
    end: number;
    chunks: PdfTextChunk[];
    text: string;
  }> = [];

  for (const chunk of sorted) {
    const fontSize = Math.max(chunk.fontSize, 1);
    const end =
      chunk.width !== 0
        ? chunk.x + Math.abs(chunk.width)
        : chunk.x + chunk.text.length * fontSize * 0.5;
    const last = clusters[clusters.length - 1];
    if (last && chunk.x - last.end <= Math.max(1.5, 0.3 * fontSize)) {
      last.chunks.push(chunk);
      last.end = Math.max(last.end, end);
    } else {
      clusters.push({ x: chunk.x, end, chunks: [chunk], text: "" });
    }
  }
  for (const cluster of clusters) {
    cluster.text = joinChunks(cluster.chunks);
  }
  return clusters.filter((cluster) => cluster.text.length > 0);
}

function categoryOfPage(page: PdfPage): string | null {
  const startChunk = page.chunks.find((chunk) =>
    /Start\s*time\s*:/i.test(chunk.text),
  );
  if (!startChunk) return null;
  const lineChunks = page.chunks.filter(
    (chunk) => Math.abs(chunk.y - startChunk.y) < 1.5,
  );
  const rightSide = lineChunks.filter((chunk) => chunk.x > page.width / 2);
  const category = normalizeWhitespace(
    joinChunks(rightSide.length > 0 ? rightSide : lineChunks),
  );
  return category.length > 0 ? category : null;
}

function findTableHeader(
  page: PdfPage,
): { y: number; columns: HeaderColumn[] } | null {
  const nrChunks = page.chunks
    .filter((chunk) => chunk.text.trim() === "Nr")
    .sort((a, b) => b.y - a.y);
  const candidateYs: number[] = [];
  for (const nr of nrChunks) {
    if (!candidateYs.some((y) => Math.abs(y - nr.y) < 1.5)) {
      candidateYs.push(nr.y);
    }
  }
  for (const y of candidateYs) {
    const lineChunks = page.chunks.filter(
      (chunk) => Math.abs(chunk.y - y) < 1.5,
    );
    const hasName = lineChunks.some((chunk) =>
      /^Name\b/i.test(chunk.text.trim()),
    );
    if (!hasName) continue;

    const clusters = clusterHeaderChunks(lineChunks);
    const bibClusters = clusters.filter((cluster) => cluster.text === "Nr");
    const nameClusters = clusters.filter((cluster) =>
      /^Name\b/i.test(cluster.text),
    );
    const natClusters = clusters.filter((cluster) => cluster.text === "NAT");
    const uciClusters = clusters.filter((cluster) => cluster.text === "UCI");

    if (bibClusters.length === 0 || bibClusters.length !== nameClusters.length) {
      continue;
    }
    const columns: HeaderColumn[] = [];
    for (let i = 0; i < bibClusters.length; i++) {
      const bibX = bibClusters[i].x;
      const nameX = nameClusters[i].x;
      let natX = natClusters[i]?.x;
      if (natX === undefined) {
        const uciX = uciClusters[i]?.x;
        const nextBibX = bibClusters[i + 1]?.x ?? page.width;
        natX = uciX !== undefined
          ? uciX - (nameX - bibX)
          : Math.min(nextBibX, page.width) - Math.max(30, nameX - bibX);
      }
      columns.push({
        bibX,
        nameX,
        natX,
        leftBound: 0,
        rightBound: page.width,
      });
    }
    columns.sort((a, b) => a.bibX - b.bibX);
    const maxEnds = columns.map((column, index) => {
      const nextBibX = columns[index + 1]?.bibX ?? page.width + 1;
      let maxEnd = column.bibX;
      for (const chunk of lineChunks) {
        if (chunk.text.trim().length === 0) continue;
        if (chunk.x < column.bibX - 1 || chunk.x >= nextBibX) continue;
        const end =
          chunk.x +
          (chunk.width !== 0
            ? Math.abs(chunk.width)
            : chunk.text.length * chunk.fontSize * 0.5);
        maxEnd = Math.max(maxEnd, end);
      }
      return maxEnd;
    });
    for (let i = 0; i < columns.length; i++) {
      columns[i].leftBound =
        i === 0 ? 0 : (maxEnds[i - 1] + columns[i].bibX) / 2;
      columns[i].rightBound =
        i === columns.length - 1
          ? page.width
          : (maxEnds[i] + columns[i + 1].bibX) / 2;
    }
    return { y, columns };
  }
  return null;
}

function parseTablePage(page: PdfPage): string[] {
  const tableHeader = findTableHeader(page);
  if (!tableHeader) {
    throw new Error("Unsupported CX startlist PDF layout: table header not found");
  }

  const { y: headerY, columns } = tableHeader;
  const footerCandidates = page.chunks
    .filter(
      (chunk) =>
        chunk.y < headerY &&
        /Entries\s*\/\s*Nations|Legend:|Timing and results/i.test(chunk.text),
    )
    .map((chunk) => chunk.y);
  const footerY =
    footerCandidates.length > 0 ? Math.max(...footerCandidates) : 0;

  const names: string[] = [];

  for (let columnIndex = 0; columnIndex < columns.length; columnIndex++) {
    const column = columns[columnIndex];
    const columnLeft = column.leftBound;
    const columnRight = column.rightBound;

    const bibCandidates = page.chunks
      .filter((chunk) => {
        if (chunk.x < columnLeft || chunk.x > columnRight) return false;
        if (chunk.x >= column.nameX - 0.5) return false;
        if (chunk.y >= headerY || chunk.y <= footerY) return false;
        return /^\s*\d{1,3}\s*$/.test(chunk.text);
      })
      .sort((a, b) => b.y - a.y || a.x - b.x);

    // Merge adjacent digit chunks that form one bib number (e.g. "11" can be
    // drawn as two separate "1" chunks at the same baseline).
    const bibChunks: Array<{ y: number; text: string }> = [];
    for (const chunk of bibCandidates) {
      const last = bibChunks[bibChunks.length - 1];
      if (last && Math.abs(last.y - chunk.y) < 1.5) {
        last.text += chunk.text.trim();
      } else {
        bibChunks.push({ y: chunk.y, text: chunk.text.trim() });
      }
    }

    for (let rowIndex = 0; rowIndex < bibChunks.length; rowIndex++) {
      const bib = bibChunks[rowIndex];
      const previous = bibChunks[rowIndex - 1];
      const next = bibChunks[rowIndex + 1];
      const upper =
        previous !== undefined ? (previous.y + bib.y) / 2 : headerY - 0.5;
      const lower =
        next !== undefined ? (bib.y + next.y) / 2 : footerY + 0.5;

      const rowChunks = page.chunks.filter(
        (chunk) =>
          chunk.y > lower &&
          chunk.y < upper &&
          chunk.x >= columnLeft &&
          chunk.x <= columnRight,
      );

      const isSubstitute = rowChunks.some((chunk) => {
        const text = chunk.text.trim();
        if (!text.includes("S-")) return false;
        if (chunk.x >= column.nameX - 0.5) return false;
        return true;
      });
      if (isSubstitute) continue;

      // Rider name/team column range. Markers like NCh/WCL and the team line
      // sit to the left of or below the rider name and use a smaller font.
      const nameArea = rowChunks.filter(
        (chunk) =>
          chunk.x >= column.nameX - 2 &&
          chunk.x < column.natX - 3 &&
          !/^(?:NCh|WCL|CCh|N|S-)$/.test(chunk.text.trim()),
      );
      if (nameArea.length === 0) continue;
      const maxFontSize = Math.max(...nameArea.map((chunk) => chunk.fontSize));
      const nameChunks = nameArea.filter(
        (chunk) => chunk.fontSize >= maxFontSize * 0.86,
      );

      const lineBuckets: Array<{ y: number; chunks: PdfTextChunk[] }> = [];
      for (const chunk of nameChunks) {
        const line = lineBuckets.find(
          (bucket) =>
            Math.abs(bucket.y - chunk.y) <=
            Math.max(1.0, chunk.fontSize * 0.2),
        );
        if (line) {
          line.chunks.push(chunk);
          line.y =
            line.chunks.reduce((sum, c) => sum + c.y, 0) /
            line.chunks.length;
        } else {
          lineBuckets.push({ y: chunk.y, chunks: [chunk] });
        }
      }
      lineBuckets.sort((a, b) => b.y - a.y);
      const parts = lineBuckets
        .map((bucket) => joinChunks(bucket.chunks))
        .filter((part) => part.length > 0);
      const name = normalizeWhitespace(parts.join(" "));
      if (name.length > 0) {
        names.push(name);
      }
    }
  }

  return names;
}

/**
 * Extract Men Elite rider names from an official ChronoRace startlist PDF
 * (both World Cup single-category and World Championships multi-category PDFs).
 */
export function parseCxParticipantsPdf(pdf: Uint8Array): string[] {
  const pages = extractPdfPages(pdf);
  const names: string[] = [];
  for (const page of pages) {
    const category = categoryOfPage(page);
    if (category === null) continue;
    if (category.toLowerCase() !== "men elite") continue;
    names.push(...parseTablePage(page));
  }
  return names;
}
