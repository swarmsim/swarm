// Run with Node 24.12+ from a checkout. All times in the CSV are seconds.
import {
  start,
  advance,
  buy,
  quote,
  production,
  output,
  ascend,
} from "../game/model.ts";
import { scouts, workers, catalog } from "../game/catalog.ts";
import { evolution, maxAscensions } from "../game/evolution.ts";
import {
  canActivate,
  availableRanks,
  points,
  treeUnlock,
} from "../game/abilities.ts";
import { command } from "../game/orders.ts";
import assert from "node:assert/strict";
function nextScout(c, rate) {
  let best,
    gain = rate * 0.8;
  for (const [i, item] of scouts.entries()) {
    if (i > 1 && !c.stock[scouts[i - 1].id] && !c.stock[item.id]) continue;
    const q = quote(c, item.id, "max");
    const extra = q.quantity * output(c, item);
    if (q.canBuy && extra > gain) {
      best = item.id;
      gain = extra;
    }
  }
  return best;
}
function promote(c) {
  // Take the highest affordable tier, including repeat purchases for meaningful growth.
  for (const item of workers.slice(1).reverse()) {
    if (!c.stock[item.output]) continue;
    const batch = quote(c, item.id, "max");
    if (batch.canBuy && batch.quantity > c.stock[item.id] * 0.5) return item.id;
  }
}
function upgrades(c) {
  for (const id of ["adaptation", "synapse"]) {
    if (id === "synapse" && !c.stock.queen) continue;
    const q = quote(c, id, 1);
    if (q.canBuy && q.cost.energy <= evolution(c).cost * 0.01) return id;
  }
}
function meatPlan(c) {
  const s = c.stock;
  if (s.drone < 100 && !s.queen && quote(c, "drone", "max").canBuy)
    return "drone";
  if (quote(c, "metabolism", 1).canBuy) return "metabolism";
  return promote(c);
}
function landPlan(c, rate) {
  const scout = nextScout(c, rate);
  if (scout) return scout;
  for (const id of ["incubation", "expansion", "hatchery"]) {
    if (quote(c, id, 1).canBuy) return id;
  }
}
function focused(c, opt) {
  const rates = production(c);
  const target = quote(c, "nexus", 1).cost;
  const wait = (k) => (target[k] - c.stock[k]) / rates[k];
  if (Math.max(wait("meat"), wait("territory")) <= opt.seconds) return;
  const upgrade = upgrades(c);
  if (upgrade) return upgrade;
  if (wait("meat") > wait("territory")) return meatPlan(c);
  return landPlan(c, rates.territory) ?? meatPlan(c);
}
function plan(c, opt) {
  const s = c.stock;
  if (s.nexus >= opt.cap) return;
  if (quote(c, "nexus", 1).canBuy) return "nexus";
  if (!s.queen && s.drone < 30)
    return quote(c, "drone", "max").canBuy ? "drone" : undefined;
  if (!s.swarmling && quote(c, "swarmling", 1).canBuy) return "swarmling";
  return focused(c, opt);
}
function readyTime(before, now) {
  if (evolution(before).ready) return before.at;
  let low = before.at,
    high = now;
  while (high - low > 1) {
    const t = Math.floor((high + low) / 2);
    if (evolution(advance(before, t)).ready) high = t;
    else low = t;
  }
  return high;
}
// Allocate the same build to the comparison groups. Each choice takes one turn.
const path = [
  "attunement",
  "surge",
  "growth",
  "brood",
  "recycling",
  "range",
  "building",
  "extraction",
  "instinct",
];
const balanced = [
  "growth",
  "range",
  "attunement",
  "brood",
  "building",
  "surge",
  "recycling",
  "extraction",
  "instinct",
];
function choose(c, opt) {
  if (opt.path && c.ascensions >= treeUnlock && points(c)) {
    const skill = opt.path.find(
      (id) =>
        availableRanks(c, id) &&
        (c.skills?.[id] ?? 0) < (opt.limits?.[id] ?? Infinity),
    );
    if (skill)
      return {
        type: "skill",
        id: skill,
        order: opt.limits?.[skill] ? 1 : "max",
      };
  }
  if (opt.abilities) {
    for (const id of opt.abilities) {
      if (id === "frenzy" && (!c.stock.drone || c.stock.nexus >= opt.cap))
        continue;
      if (canActivate(c, id)) return { type: "ability", id };
    }
  }
  const id = plan(c, opt);
  if (id) return { type: "buy", id, order: "max" };
}
const powers = ["overdrive", "frenzy", "conversion", "harvest"];
const groups = new Map(catalog.map((x) => [x.id, x.group]));
const profiles = {
  unskilled: {},
  builder: { path },
  active: { path, abilities: powers },
  boosts: { path, abilities: powers.slice(0, 2) },
  trades: { path, abilities: powers.slice(2) },
  balanced: { path: balanced, abilities: powers },
  specialist: {
    path,
    abilities: powers,
    limits: { growth: 5, brood: 5, range: 5, building: 5 },
  },
  twiceDaily: { path, visit: 43200 },
  periodic: { path, abilities: powers, visit: 600 },
  passive: { path, visit: 600 },
  idle: { path, visit: 1800 },
  casual: {
    path: [
      "attunement",
      "range",
      "building",
      "growth",
      "brood",
      "surge",
      "instinct",
    ],
    visit: 600,
  },
};
function schedule(opt, seed, run) {
  let time = 0,
    turn = 0,
    previous = "Units",
    random = seed * 104729 + run * 13007;
  return (action) => {
    if (turn++ === 0) return 0;
    let step = 3;
    if (seed) {
      random = (1664525 * random + 1013904223) >>> 0;
      step = 2 + Math.floor(random / 2 ** 30);
      if (action) {
        const tab = action.type === "buy" ? groups.get(action.id) : action.type;
        if (tab !== previous) step += 2;
        previous = tab;
      }
    }
    // Three minutes at the start of every run. Later visits last 30 seconds.
    if (
      opt.visit &&
      time + step >=
        (time < 180 ? 180 : Math.floor(time / opt.visit) * opt.visit + 30)
    )
      time = (Math.floor(time / opt.visit) + 1) * opt.visit;
    else time += step;
    return time;
  };
}
function run(initial, opt, seed) {
  let state = initial,
    action,
    orders = 0;
  const counts = { overdrive: 0, conversion: 0, harvest: 0, frenzy: 0 };
  const clock = schedule(opt, seed, initial.ascensions);
  const origin = initial.at;
  for (let turn = 0; turn < 10000; turn++) {
    const t = clock(action),
      now = origin + t * 1000;
    const c = advance(state, now);
    if (evolution(c).ready) {
      const ready = (readyTime(state, now) - origin) / 1000;
      assert.ok(ready <= t && ready > 0);
      return {
        reset: ascend(c),
        row: [
          seed,
          initial.ascensions + 1,
          ready,
          t,
          c.stock.nexus,
          orders,
          ...Object.values(counts),
        ],
      };
    }
    action = choose(c, opt);
    if (!action) continue;
    orders++;
    if (action.type === "ability") counts[action.id]++;
    state =
      action.type === "buy"
        ? buy(c, action.id, action.order)
        : command(c, action);
  }
  throw Error("Stalled at " + initial.ascensions);
}
console.log(
  "profile,seed,run,ready,total,nexuses,actions,overdrive,conversion,harvest,frenzy",
);
const seeds = Number(process.env.SEEDS ?? 0);
const names = process.argv.slice(2);
for (const name of names.length ? names : Object.keys(profiles)) {
  assert.ok(Object.hasOwn(profiles, name));
  const opt = { cap: 100, seconds: 3, ...profiles[name] };
  for (let seed = seeds ? 1 : 0; seed <= seeds; seed++) {
    let c = start(0);
    for (let i = 0; i < maxAscensions; i++) {
      const { reset, row } = run(c, opt, seed);
      c = reset;
      console.log([name, ...row].join(","));
    }
  }
}
