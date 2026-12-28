import { appendFileSync } from "node:fs";

export function isDebug(): boolean {
  return Boolean(process.env.BIKE_BUDDY_DEBUG);
}

export function log(scope: string, message: string): void {
  if (!isDebug()) {
    return;
  }

  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  appendFileSync("debug.log", `[${timestamp}] [${scope}] ${message}\n`);
}
