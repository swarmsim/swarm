import {
  activeMs,
  baseEnergy,
  structureFactor,
  outputFactor,
  tick,
  timedFactor,
  type Skills,
  type Cooldowns,
} from "./abilities.ts";
import { ascensionBonus, evolution } from "./evolution.ts";
import {
  catalog,
  initial,
  nexus,
  resources,
  workers,
  scouts,
  type Item,
  type Stock,
} from "./catalog.ts";
import {
  freshRecords,
  produced,
  biomassRate,
  nextRun,
  withRecords,
  type Records,
} from "./records.ts";
import {
  withUnlocks,
  durations,
  meetsRate,
  type Project,
  progress,
  share,
  type Funding,
  type Title,
  type World,
} from "./projects.ts";
export { catalog };
export type Order = number | "half" | "max";
export function isOrder(value: unknown): value is Order {
  return (
    value === "max" ||
    value === "half" ||
    (typeof value === "number" && Number.isSafeInteger(value) && value > 0)
  );
}
export type LogEntry = { time: number; id: string; quantity: number };
export type Colony = {
  at: number;
  stock: Stock;
  ascensions: number;
  harvest: number;
  log: LogEntry[];
  nexusCurve?: true;
  skills?: Skills;
  cooldowns?: Cooldowns;
  refunded?: true;
  records?: Records;
  projects?: Funding;
  title?: Title;
  unread?: Title[];
  world?: World;
  emblem?: boolean;
};
export const limit = 1e200;
export function start(at: number): Colony {
  const empty = Object.fromEntries(
    [...resources, ...catalog.map((x) => x.id)].map((k) => [k, 0]),
  );
  return {
    at,
    stock: { ...empty, ...initial },
    ascensions: 0,
    nexusCurve: true,
    records: freshRecords(at),
    harvest: 0,
    log: [{ time: at, id: "start", quantity: 1 }],
  };
}
const boosts: Record<string, string> = {
  meat: "metabolism",
  larva: "incubation",
  drone: "synapse",
  territory: "adaptation",
};
function multiplier(c: Colony, key: string) {
  const boost = boosts[key];
  return (
    ascensionBonus(c.ascensions) *
    (boost ? 2 ** c.stock[boost] : 1) *
    outputFactor(c, key)
  );
}
export function output(c: Colony, item: Item) {
  if (item === nexus) return nexusRate(c, 1);
  return item.rate * multiplier(c, item.output);
}
function nexusRate(c: Colony, count: number) {
  return baseEnergy(c, count) * timedFactor(c, "overdrive");
}
export function nextNexusGain(c: Colony) {
  const count = c.stock.nexus;
  return nexusRate(c, count + 1) - nexusRate(c, count);
}
const structures = catalog.filter(
  (x) => x.group === "Structures" && x !== nexus,
);
export function production(c: Colony): Stock {
  const s = c.stock;
  const rates: Stock = {
    larva: s.invisiblehatchery * multiplier(c, "larva"),
    energy: nexusRate(c, s.nexus),
    territory: 0,
  };
  for (const unit of workers) rates[unit.output] = s[unit.id] * output(c, unit);
  for (const unit of [...structures, ...scouts])
    rates[unit.output] += s[unit.id] * output(c, unit);
  if (c.projects?.active && meetsRate(c, c.projects.active))
    rates.meat *= 1 - share;
  return rates;
}
// Integrate the finite chain analytically. Each higher tier contributes
// s * rate1 * ... * rateN * dt^N / N! even when the server was asleep.
function interval(c: Colony, dt: number) {
  const stock = { ...c.stock };
  let biomass = 0;
  for (let i = 0; i < workers.length; i++) {
    let amount = c.stock[workers[i].id];
    if (!amount) continue;
    for (let j = i; j > 0; j--) {
      const unit = workers[j];
      if (c.stock[unit.output] === limit) {
        amount = 0;
        break;
      }
      amount = Math.min(limit, (amount * output(c, unit) * dt) / (i - j + 1));
      stock[unit.output] = Math.min(limit, stock[unit.output] + amount);
    }
    // Only the intermediate populations are capped. With at most 1e200
    // drones and a 2^200 bonus even a full Date range fits in a Number.
    biomass += (amount * output(c, workers[0]) * dt) / (i + 1);
  }
  return { stock, biomass };
}

// The polynomial changes as soon as a producer fills up. Split only at
// those instants, so a long offline interval earns the same as short visits.
function segment(c: Colony, dt: number) {
  function fills(stock: Stock) {
    return workers.some(
      ({ id, output }) =>
        c.stock[id] < limit &&
        stock[id] === limit &&
        (id === "drone" || c.stock[output] !== limit),
    );
  }
  let end = interval(c, dt);
  if (!fills(end.stock)) return { ...end, dt };
  let lo = 0,
    hi = dt;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    const trial = interval(c, mid);
    if (fills(trial.stock)) {
      hi = mid;
      end = trial;
    } else lo = mid;
  }
  return { ...end, dt: hi };
}

// Splitting an interval at a save can leave the result a few ulps
// below an integer. Keep real fractions between purchases.
function snapInteger(value: number) {
  const whole = Math.round(value);
  const tolerance = Math.min(1e-8, 2 * Number.EPSILON * whole);
  return Math.abs(value - whole) <= tolerance ? whole : value;
}
function cascade(c: Colony, dt: number) {
  let earned = 0;
  let stock = c.stock;
  while (dt > 0) {
    const step = segment({ ...c, stock }, dt);
    earned += step.biomass;
    stock = step.stock;
    dt -= step.dt;
  }
  for (const { id } of workers) stock[id] = snapInteger(stock[id]);
  return { stock, earned };
}
// Drone output cannot fall between orders. Find the first eligible
// millisecond, including when a worker tier saturates during the wait.
function fundingDelay(c: Colony, id: Project, span: number, stock: Stock) {
  if (meetsRate(c, id)) return 0;
  if (!meetsRate({ ...c, stock }, id)) return span;
  let lo = 0,
    hi = Math.ceil(span);
  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2);
    const trial = cascade(c, mid / 1000);
    if (meetsRate({ ...c, stock: trial.stock }, id)) hi = mid;
    else lo = mid;
  }
  return Math.min(span, hi);
}

function contributingBiomass(c: Colony, delay: number, elapsed: number) {
  const origin = delay ? { ...c, stock: cascade(c, delay / 1000).stock } : c;
  return cascade(origin, elapsed / 1000).earned;
}
// Integrate only the funded part. Gross harvest and worker growth always
// use the uninterrupted interval, independently of cosmetic progress.
function credit(
  c: Colony,
  span: number,
  stock: Stock,
  earned: number,
  legacy: boolean,
): Partial<Colony> {
  const id = c.projects?.active;
  if (!id || !earned) {
    stock.meat += earned;
    return {};
  }
  const delay = legacy ? 0 : fundingDelay(c, id, span, stock);
  if (delay === span) {
    stock.meat += earned;
    return {};
  }
  const prior = progress(c, id),
    remaining = durations[id] - prior;
  const elapsed = Math.min(remaining, span - delay);
  const funded =
    elapsed === span ? earned : contributingBiomass(c, delay, elapsed);
  stock.meat += earned - funded * share;
  return {
    projects: {
      ...c.projects,
      active: elapsed === remaining ? null : id,
      elapsed: { ...c.projects?.elapsed, [id]: prior + elapsed },
    },
  };
}

export function advance(c: Colony, now: number) {
  if (!c.cooldowns || now <= c.at) return simulate(c, now, "current");
  // At most two boosts can expire. Each interval has constant multipliers.
  const ends = [activeMs(c, "overdrive"), activeMs(c, "frenzy")].sort(
    (a, b) => a - b,
  );
  let current = c;
  for (const ms of [...ends, now - c.at]) {
    const end = Math.min(now, c.at + ms);
    if (end <= current.at) continue;
    const cooldowns = tick(current, end - current.at);
    current = { ...simulate(current, end, "current"), cooldowns };
  }
  return current;
}

export function advanceLegacy(c: Colony, now: number) {
  return simulate(c, now, "legacy");
}

export function settleRules(
  c: Colony,
  projects: number,
  nexuses = projects,
): Colony {
  const funded = settleProjects(c, projects);
  if (funded.nexusCurve) return funded;
  return { ...advanceLegacy(funded, nexuses), nexusCurve: true };
}

// Keep time already paid for under the original project rules.
function settleProjects(c: Colony, cutover: number): Colony {
  if (!c.projects?.active || c.projects.rated) return c;
  return simulate(
    { ...c, projects: { ...c.projects, rated: true } },
    cutover,
    c.nexusCurve ? "current" : "legacy",
    true,
  );
}
// Accumulate in units of the current production bonus so exact prices
// stay attainable after splitting an interval across multiple sessions.
function energyAfter(c: Colony, ms: number, rate: number) {
  if (!rate) return c.stock.energy;
  const bonus = ascensionBonus(c.ascensions);
  const energy = c.stock.energy + (rate * ms) / 1000;
  return Math.min(limit, snapInteger(energy / bonus) * bonus);
}

function simulate(
  c: Colony,
  now: number,
  rules: "current" | "legacy",
  legacyProjects = false,
): Colony {
  if (now <= c.at) return c;
  const dt = (now - c.at) / 1000,
    { stock, earned } = cascade(c, dt),
    rates = production(c);
  for (const key of ["larva", "territory"])
    stock[key] = Math.min(limit, stock[key] + rates[key] * dt);
  const rate =
    rules === "legacy"
      ? (c.stock.nexus * ascensionBonus(c.ascensions)) / 10
      : rates.energy;
  stock.energy = energyAfter(c, now - c.at, rate);
  const funding = credit(c, now - c.at, stock, earned, legacyProjects);
  const harvest = c.harvest + earned;
  const records = produced(c, stock, rates.territory * dt);
  return withUnlocks(c, { ...c, ...funding, stock, at: now, harvest, records });
}
function lookup(id: string) {
  const item = catalog.find((x) => x.id === id);
  if (!item) throw new Error("Unknown item");
  return item;
}
function affordable(balance: number, price: number) {
  const count = Math.floor(balance / price);
  // Division can round across a batch boundary. Check the actual debit.
  // Above the safe integer range, step by one representable count.
  const step = Math.max(1, count * (Number.EPSILON / 2));
  if (count * price > balance) return count - step;
  return (count + step) * price <= balance ? count + step : count;
}
// At large populations adjacent representable totals can be many units
// apart. Round Max down to a reachable total before pricing the order.
function maxBatch(current: number, available: number) {
  const count = Math.min(limit - current, available);
  const total = current + count;
  if (total <= Number.MAX_SAFE_INTEGER) return count;
  const reachable =
    total - current > count ? total - total * (Number.EPSILON / 2) : total;
  return Math.floor(reachable - current);
}
function imprecise(current: number, quantity: number) {
  const total = current + quantity;
  // Fractional production can round in either direction when the total
  // crosses a power of two. Scale the tolerance with the batch, but never
  // accept an ambiguous whole-unit gain or a hatch that rounds away.
  const error = Math.abs(total - current - quantity);
  return error >= 0.5 || error > quantity * 1e-8;
}
function batchQuantity(current: number, max: number, order: Order) {
  if (typeof order === "number") return order;
  // Half of a reachable gain may itself fall between two stored counts.
  const count = order === "half" ? maxBatch(current, Math.floor(max / 2)) : max;
  return Math.max(1, count);
}
export function quote(c: Colony, id: string, order: Order) {
  const item = lookup(id);
  const flat = item.group === "Units";
  const factorForStructure =
    item.group === "Structures" ? structureFactor(c) : 1;
  const factor = flat ? 1 : 4 ** c.stock[id] * factorForStructure;
  const entries = Object.entries(item.cost);
  const available = Math.min(
    ...entries.map(([key, n]) => affordable(c.stock[key], n * factor)),
  );
  const max = flat
    ? maxBatch(c.stock[id], available)
    : Math.min(1, available, 100 - c.stock[id]);
  const quantity = batchQuantity(c.stock[id], max, order);
  const cost = Object.fromEntries(
    entries.map(([k, n]) => [k, n * quantity * factor]),
  );
  const tooSmall = imprecise(c.stock[id], quantity);
  return {
    quantity,
    cost,
    canBuy: quantity <= max && !tooSmall,
    max,
    tooSmall,
  };
}
function record(c: Colony, id: string, quantity: number) {
  return [{ time: c.at, id, quantity }, ...c.log].slice(0, 20);
}
export function buy(c: Colony, id: string, order: Order): Colony {
  if (!isOrder(order)) throw new Error("Invalid quantity");
  const { quantity, cost, canBuy } = quote(c, id, order);
  if (!canBuy) throw new Error("Insufficient resources");
  const stock = { ...c.stock };
  for (const [key, n] of Object.entries(cost))
    stock[key] = Math.max(0, stock[key] - n);
  stock[id] += quantity;
  const records = { ...withRecords(c).records! };
  const item = lookup(id);
  if (item.group === "Units") records.hatched += quantity;
  if (workers.includes(item))
    records.highest = Math.max(records.highest, item.tier);
  records.peak = Math.max(records.peak, biomassRate({ ...c, stock }));
  return withUnlocks(c, { ...c, stock, records, log: record(c, id, quantity) });
}
export function ascend(
  c: Colony,
  rules: "current" | "legacy" = "current",
): Colony {
  if (!evolution(c, rules).ready) throw new Error("Ascension unavailable");
  return withUnlocks(c, {
    ...c,
    ...start(c.at),
    cooldowns: undefined,
    refunded: undefined,
    ascensions: c.ascensions + 1,
    harvest: c.harvest,
    records: nextRun(c),
    log: record(c, "ascend", 1),
  });
}
