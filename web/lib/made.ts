// Transfers the manager says they have made since the last deadline. FPL keeps those private
// until the next deadline, so without a login token this is the only way the app can see them.
// They live in this browser only, per team and for one gameweek, and travel to this app's server
// in the X-Gaffer-Made header, which applies them to the public squad with FPL's rules checked.
//
// They are kept as made, in order, never merged: on FPL, A for B then B for C is two transfers,
// and so is buying A back, and both count against the free transfers.

export interface MadeTransfer {
  out: number; // player id sold
  in: number; // player id bought
  outName: string;
  inName: string;
  paid: number; // tenths of £m paid for the player bought; 0 when unknown
}

export interface MadeRecord {
  gameweek: number; // the gameweek they were made for: after its deadline FPL shows them itself
  moves: MadeTransfer[];
}

/** The records of every team this browser has entered transfers for, by team id. */
export type MadeStore = Record<string, MadeRecord>;

/** The header value: "101>201@45,113>206@85", in the order they were made. */
export function madeHeader(moves: MadeTransfer[]): string {
  return moves.map((m) => `${m.out}>${m.in}${m.paid > 0 ? `@${m.paid}` : ""}`).join(",");
}

/** A price as the API writes it ("£8.5m") in tenths of £m (85), or 0 if it cannot be read. */
export function priceTenths(price: string | undefined): number {
  const n = Number((price ?? "").replace(/[£m\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10) : 0;
}

/** The transfers that apply to a team now: none from an earlier gameweek. */
export function currentMade(store: MadeStore, teamId: number | null, gameweek: number | null): MadeTransfer[] {
  if (teamId === null) return [];
  const rec = store[String(teamId)];
  if (rec === undefined) return [];
  if (gameweek !== null && rec.gameweek !== gameweek) return [];
  return rec.moves;
}

/** The store with a team's record replaced (or removed, when it has no transfers left). */
export function withRecord(store: MadeStore, teamId: number, rec: MadeRecord | null): MadeStore {
  const next = { ...store };
  if (rec === null || rec.moves.length === 0) delete next[String(teamId)];
  else next[String(teamId)] = rec;
  return next;
}

const MADE_KEY = "gaffer.made";

/** Storage can be missing or throw (private windows, blocked site data): the app works without it. */
export function loadMade(): MadeStore {
  try {
    const raw = localStorage.getItem(MADE_KEY);
    if (raw === null) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const store: MadeStore = {};
    for (const [team, rec] of Object.entries(parsed as Record<string, MadeRecord>)) {
      if (/^\d+$/.test(team) && typeof rec?.gameweek === "number" && Array.isArray(rec.moves)) store[team] = rec;
    }
    return store;
  } catch {
    return {};
  }
}

export function saveMade(store: MadeStore): void {
  try {
    if (Object.keys(store).length === 0) localStorage.removeItem(MADE_KEY);
    else localStorage.setItem(MADE_KEY, JSON.stringify(store));
  } catch {
    // ignore
  }
}
