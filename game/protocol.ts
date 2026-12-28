import type { EvolutionAction } from "./abilities.ts";
import type { ProjectAction } from "./projects.ts";
import type { Colony, Order } from "./model.ts";
import type { Metric } from "./rank.ts";
export type Player = {
  id: string;
  name: string;
  version: number;
  colony: Colony;
};
// Session and action responses carry the player's server rank by lifetime
// biomass; 0 means the player has not appeared in the standings yet.
export type Session = Player & { rank: number; linked: boolean };
export const deviceCodeLifetimeMs = 5 * 60_000;
export type Standing = Pick<Player, "id" | "name"> &
  Omit<Colony, "log" | "records" | "unread">;
export type Stats = {
  harvest: number;
  size: number;
  rate: number;
  territory: number;
  energy: number;
  ascensions: number;
};
export type BoardRow = Pick<Player, "id" | "name"> &
  Pick<Colony, "title" | "emblem"> &
  Stats & { milestone: boolean; rank: number; change?: number };
export type BoardPage = {
  metric: Metric;
  total: number;
  leader?: BoardRow;
  you?: BoardRow;
  next?: BoardRow;
  nearby?: BoardRow[];
  rows: BoardRow[];
};
export type Action =
  | EvolutionAction
  | ProjectAction
  | { type: "buy"; id: string; order: Order }
  | { type: "ascend" }
  | { type: "rename"; name: string };

export function validName(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9 _-]{1,19}$/.test(value.trim())
  )
    throw Error("Use 2–20 letters, digits, spaces, underscores or dashes.");
  return value.trim();
}
