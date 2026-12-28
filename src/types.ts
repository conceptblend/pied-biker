export type StartlistStatus = "matched" | "no_match" | "unavailable";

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
}

export interface OutputRace {
  name: string;
  date: string;
  url: string;
  country: string;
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
