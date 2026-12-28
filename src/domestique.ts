import type { Race } from "./types.js";

export function extractEmbeddedJson(html: string, varName: string): unknown {
  throw new Error("not implemented");
}

export function parseRacesPage(html: string): Race[] {
  throw new Error("not implemented");
}

export function parseStartlist(html: string): string[] {
  throw new Error("not implemented");
}
