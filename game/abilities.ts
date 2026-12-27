import { nexus } from "./catalog.ts";
import { ascensionBonus } from "./evolution.ts";
import type { Colony } from "./model.ts";

export const treeUnlock = 10,
  rankLimit = 15,
  prerequisite = 5;
export const branches = {
  metabolism: ["growth", "brood", "recycling"],
  expansion: ["range", "building", "extraction"],
  transcendence: ["attunement", "surge", "instinct"],
} as const;
export type Branch = keyof typeof branches;
export type Skill = (typeof branches)[Branch][number];
export type Skills = Partial<Record<Skill, number>>;
const skills = Object.values(branches).flat();
const parents = new Map<Skill, Skill>();
for (const [a, b, c] of Object.values(branches)) {
  parents.set(b, a);
  parents.set(c, b);
}
export const perRank = {
  growth: 10,
  brood: 10,
  recycling: 1,
  range: 10,
  building: 2,
  extraction: 1,
  attunement: 0.5,
  surge: 3,
  instinct: 5,
};
export const powers = {
  overdrive: { unlock: 1, cooldown: 300000 },
  conversion: { unlock: 3, cooldown: 180000 },
  harvest: { unlock: 3, cooldown: 300000 },
  frenzy: { unlock: 5, cooldown: 480000 },
};
export type Power = keyof typeof powers;
export const powerIds = Object.keys(powers) as Power[];
export type Cooldowns = Partial<Record<Power, number>>;
export type EvolutionAction =
  | { type: "skill"; id: Skill; order: 1 | "max" }
  | { type: "ability"; id: Power }
  | { type: "respec" };

function rankOf(c: Traits, id: Skill) {
  return c.skills?.[id] ?? 0;
}
export function points(c: Colony) {
  return (
    c.ascensions - Object.values(c.skills ?? {}).reduce((a, b) => a + b, 0)
  );
}
export function requires(c: Colony, id: Skill) {
  const parent = parents.get(id);
  return parent && rankOf(c, parent) < prerequisite ? parent : undefined;
}
export function availableRanks(c: Colony, id: Skill) {
  if (c.ascensions < treeUnlock || requires(c, id)) return 0;
  return Math.min(points(c), rankLimit - rankOf(c, id));
}
function learn(c: Colony, id: unknown, order: unknown): Colony {
  const skill = skills.find((s) => s === id);
  if (!skill || (order !== 1 && order !== "max"))
    throw Error("Skill unavailable");
  const available = availableRanks(c, skill);
  if (!available) throw Error("Skill unavailable");
  const rank = rankOf(c, skill) + (order === "max" ? available : 1);
  return { ...c, skills: { ...c.skills, [skill]: rank } };
}

type Traits = Pick<Colony, "skills" | "ascensions" | "cooldowns">;
export function boost(c: Traits, id: Skill) {
  return rankOf(c, id) * perRank[id];
}
export type Timed = "overdrive" | "frenzy";
export function durationMs(c: Traits, id: Timed) {
  // Phase in Overdrive while the early runs are short.
  return id === "frenzy" ? 90000 : Math.min(60000, 10000 + c.ascensions * 5000);
}
export function activeMs(c: Traits, id: Timed) {
  const left = c.cooldowns?.[id];
  return left ? Math.max(0, left - powers[id].cooldown + durationMs(c, id)) : 0;
}
export function bonusPercent(c: Traits, id: Timed) {
  return id === "overdrive"
    ? 200 + boost(c, "surge")
    : 100 + boost(c, "instinct");
}
export function timedFactor(c: Traits, id: Timed) {
  return activeMs(c, id) > 0 ? 1 + bonusPercent(c, id) / 100 : 1;
}
export function outputFactor(c: Traits, key: string) {
  if (key === "larva") return 1 + boost(c, "brood") / 100;
  const base =
    key === "meat"
      ? boost(c, "growth")
      : key === "territory"
        ? boost(c, "range")
        : 0;
  return (1 + base / 100) * timedFactor(c, "frenzy");
}

// Three Nexuses deliver half the limiting rate. Divide last to avoid
// rounding 0.8 down and adding a second to the displayed countdown.
export function baseEnergy(c: Colony, count = c.stock.nexus) {
  const ceiling = nexus.rate * 100 * 4;
  return (
    ((ceiling * count) / (100 * (count + 3))) *
    ascensionBonus(c.ascensions) *
    (1 + boost(c, "attunement") / 100)
  );
}
export function structureFactor(c: Colony) {
  return (100 - boost(c, "building")) / 100;
}
export const tradePercent = 25;
export function trade(c: Colony, id: Power) {
  if (id !== "conversion" && id !== "harvest") return;
  const biomass = id === "conversion";
  const resource = biomass ? "meat" : "territory";
  const seconds = biomass
    ? 15 + boost(c, "recycling")
    : 25 + boost(c, "extraction");
  const cost = c.stock[resource] * (tradePercent / 100);
  const minimum = nexus.cost[resource];
  return { resource, cost, minimum, seconds, energy: baseEnergy(c) * seconds };
}
export function canActivate(c: Colony, id: Power) {
  if (c.ascensions < powers[id].unlock || c.cooldowns?.[id]) return false;
  if (id === "frenzy") return true;
  if (!c.stock.nexus) return false;
  const price = trade(c, id);
  return !price || c.stock[price.resource] >= price.minimum;
}
function activate(c: Colony, id: unknown): Colony {
  const power = powerIds.find((p) => p === id);
  if (!power || !canActivate(c, power)) throw Error("Ability unavailable");
  const cooldowns = { ...c.cooldowns, [power]: powers[power].cooldown };
  const price = trade(c, power);
  if (!price) return { ...c, cooldowns };
  const stock = { ...c.stock };
  stock[price.resource] -= price.cost;
  stock.energy += price.energy;
  return { ...c, stock, cooldowns };
}
export function evolve(
  c: Colony,
  action: { type?: unknown; id?: unknown; order?: unknown },
): Colony {
  if (action.type === "skill") return learn(c, action.id, action.order);
  if (action.type === "ability") return activate(c, action.id);
  if (action.type !== "respec" || c.refunded || !c.skills)
    throw Error("Skill unavailable");
  return { ...c, skills: undefined, refunded: true };
}
export function tick(c: Colony, elapsed: number): Cooldowns | undefined {
  if (!c.cooldowns) return;
  const left: Cooldowns = {};
  for (const id of powerIds) {
    const time = c.cooldowns[id];
    if (time && time > elapsed) left[id] = time - elapsed;
  }
  return Object.keys(left).length ? left : undefined;
}

function validMap<T extends string>(
  map: Partial<Record<T, number>>,
  ids: readonly T[],
  check: (id: T, value: number) => boolean,
) {
  if (!map || typeof map !== "object") return false;
  const keys = Object.keys(map);
  return (
    keys.length > 0 &&
    keys.every((key) => {
      const id = ids.find((name) => name === key);
      if (!id) return false;
      const value = map[id];
      return (
        value !== undefined &&
        Number.isSafeInteger(value) &&
        value > 0 &&
        check(id, value)
      );
    })
  );
}
function validBuild(c: Colony) {
  if (c.refunded !== undefined && c.refunded !== true) return false;
  if (c.skills !== undefined || c.refunded) {
    if (c.ascensions < treeUnlock) return false;
  }
  if (
    c.skills !== undefined &&
    !validMap(
      c.skills,
      skills,
      (id, rank) => rank <= rankLimit && !requires(c, id),
    )
  )
    return false;
  return points(c) >= 0;
}
export function validEvolution(c: Colony) {
  if (!validBuild(c)) return false;
  return (
    c.cooldowns === undefined ||
    validMap(
      c.cooldowns,
      powerIds,
      (id, time) =>
        time <= powers[id].cooldown && c.ascensions >= powers[id].unlock,
    )
  );
}
