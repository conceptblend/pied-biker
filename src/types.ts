export type StartlistStatus = "matched" | "no_match" | "unavailable";

export type Discipline = "road" | "cyclocross";

export interface Race {
  date: string;                 // dateStart, YYYY-MM-DD
  title: string;
  edition_url: string;
  country: string;
  time_start: string | null;
  time_end: string | null;
  distance: number | null;
  location_start: string | null;
  location_end: string | null;
  stage_type: string | null;    // "multi-stage" | "one-day" | ... from matchcenter, null when unenriched
  stage_number: number | null;
  total_stages: number | null;
  state: string;                // "upcoming" | "ongoing" | ...
  discipline: Discipline;
  classification: string | null; // "CDM" | "CM" | null
  source_id: string | null;      // legacy CX numeric race id (official sources use null); road: null
  startlist_pdf_urls?: string[]; // CX CM: official ChronoRace PDF candidate URLs tried in order; not output
}

export interface OutputRace {
  name: string;
  date: string;
  url: string;
  country: string;
  discipline: Discipline;
  classification: string | null;
  time_start: string | null;
  time_end: string | null;
  distance: number | null;
  location_start: string | null;
  location_end: string | null;
  stage_info: string | null;
  startlist_status: StartlistStatus;
  matched_riders: string[];
}

export interface Output {
  generated_at: string;
  race_date: string | null;
  races: OutputRace[];
}
