import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, ascend, buy, start, production } from "../game/model.ts";
import { command, durations, earnedTitle } from "../game/projects.ts";
import { exportSave, parseBackup } from "../game/local.ts";
function mature() {
  const c = buy(start(0), "drone", 1);
  c.harvest = 1e200;
  c.stock.drone = 1e200;
  return c;
}
const hive = { type: "project", id: "hive" } as const;
test("projects require lifetime biomass, fund one at a time and preserve suspended work", () => {
  assert.throws(() => command(start(0), hive));
  const c = command(mature(), hive);
  assert.equal(production(c).meat, 0.75e200);
  const midway = advance(c, 900000);
  assert.ok(Math.abs(midway.stock.meat / (675 * 1e200) - 1) < 1e-14);
  assert.equal(midway.projects?.elapsed.hive, 900000);
  const paused = command(midway, { type: "project", id: null });
  const later = advance(paused, 1800000);
  assert.ok(Math.abs(later.stock.meat / (1575 * 1e200) - 1) < 1e-14);
  assert.equal(later.projects?.elapsed.hive, 900000);
  const switched = command(command(later, hive), {
    type: "project",
    id: "stellar",
  });
  const next = advance(switched, 2700000);
  assert.equal(next.projects?.elapsed.hive, 900000);
  assert.equal(next.projects?.elapsed.stellar, 900000);
  const finished = advance(command(next, hive), 4500000);
  assert.equal(finished.projects?.active, null);
  assert.equal(finished.projects?.elapsed.hive, 1800000);
  assert.ok(Math.abs(finished.stock.meat / (3825 * 1e200) - 1) < 1e-14);
  assert.throws(() => command(finished, hive));
});
test("funding ends exactly at completion even across accelerating production and drone saturation", () => {
  const c = mature();
  c.stock.drone = 1e150;
  c.stock.queen = 1e199;
  const active = command(c, hive),
    end = durations.hive;
  const split = advance(advance(active, end), 2 * end),
    whole = advance(active, 2 * end);
  const free = advance(c, 2 * end);
  assert.equal(whole.harvest, free.harvest);
  assert.equal(whole.records?.peak, free.records?.peak);
  assert.equal(
    whole.stock.meat,
    free.stock.meat - advance(c, end).stock.meat / 4,
  );
  assert.ok(Math.abs(split.stock.meat / whole.stock.meat - 1) < 1e-12);
  assert.deepEqual(whole.projects, split.projects);
});
test("achievements, equipped rewards and ongoing projects survive ascension but idle time needs producers", () => {
  const c = mature();
  assert.ok(earnedTitle(c, "pioneer"));
  assert.throws(() => command(start(0), { type: "title", id: "pioneer" }));
  assert.throws(() => command(c, { type: "title", id: "hive" }));
  assert.throws(() => command(c, { type: "world", id: "hive" }));
  assert.throws(() => command(c, { type: "emblem", enabled: true }));
  const done = advance(command(c, hive), durations.hive);
  const dressed = command(command(done, { type: "title", id: "hive" }), {
    type: "world",
    id: "hive",
  });
  const working = command(dressed, { type: "project", id: "orbit" });
  working.stock.energy = 1000;
  const next = advance(ascend(working), 1e8);
  assert.equal(next.projects?.elapsed.orbit ?? 0, 0);
  assert.equal(next.projects?.active, "orbit");
  assert.equal(next.title, "hive");
  assert.equal(next.world, "hive");
  const idle = advance(buy(next, "drone", 1), next.at + durations.orbit);
  assert.equal(idle.projects?.elapsed.orbit ?? 0, 0);
  idle.stock.drone = 1e175;
  const complete = advance(idle, idle.at + durations.orbit);
  assert.equal(
    command(complete, { type: "emblem", enabled: true }).emblem,
    true,
  );
  assert.equal(command(complete, { type: "title", id: null }).title, undefined);
  assert.equal(command(complete, { type: "world", id: null }).world, undefined);
});
test("backups reject forged or impossible project states and preserve offline progress", () => {
  const c = command(mature(), hive);
  const raw = exportSave(
    { id: "a", name: "Atlas", version: 0, colony: c },
    1234,
  );
  assert.equal(parseBackup(raw).colony.projects?.elapsed.hive, 1234);
  for (const bad of [
    { title: "galactic" },
    { world: "orbit" },
    { emblem: true },
    { harvest: 0 },
    { projects: null },
    { projects: { active: null, elapsed: [] } },
    { projects: { active: null, elapsed: "" } },
    { projects: { active: null, elapsed: null } },
    { projects: { active: null, elapsed: { hive: 1.5 } } },
    { projects: { active: null, elapsed: { hive: "1" } } },
    { projects: { active: "bad", elapsed: {} } },
    { projects: { active: null, elapsed: { junk: 0 } } },
    { projects: { active: "hive", elapsed: { hive: 1800000 } } },
    { projects: { active: null, elapsed: { orbit: -1 } } },
    { projects: { active: null, elapsed: { stellar: 1e10 } } },
  ]) {
    const copy = JSON.parse(raw);
    Object.assign(copy.colony, bad);
    assert.throws(() => parseBackup(JSON.stringify(copy)));
  }
});
test("permanent titles unlock at each lifetime milestone", () => {
  const c = start(0);
  for (const [id, field, goal] of [
    ["pioneer", "highest", 1],
    ["royal", "highest", 2],
    ["architect", "highest", 10],
    ["explorer", "territory", 1000],
  ] as const) {
    c.records![field] = goal - 1;
    assert.equal(earnedTitle(c, id), false);
    c.records![field] = goal;
    assert.equal(earnedTitle(c, id), true);
  }
  for (const [id, goal] of [
    ["reborn", 1],
    ["eternal", 100],
  ] as const) {
    c.ascensions = goal - 1;
    assert.equal(earnedTitle(c, id), false);
    c.ascensions = goal;
    assert.equal(earnedTitle(c, id), true);
  }
  assert.equal(earnedTitle(c, "titan"), false);
  c.harvest = 1e200;
  assert.equal(earnedTitle(c, "titan"), true);
  for (const id of ["toString", "__proto__", ["hive"], "bogus", undefined]) {
    assert.throws(() => command(c, { type: "project", id }));
    assert.throws(() => command(c, { type: "title", id }));
  }
  c.stock.drone = 1e150;
  const active = command(c, hive);
  assert.throws(() => command(active, hive));
  assert.throws(() => command(c, { type: "project", id: null }));
});
test("all four projects finish on schedule and equipped cosmetics round trip without production bonuses", () => {
  let c = mature();
  c.stock.drone = 1e200;
  c.stock.metabolism = 70;
  for (const [id, ms] of [
    ["hive", 1800000],
    ["orbit", 7200000],
    ["stellar", 28800000],
    ["galactic", 86400000],
  ] as const) {
    const active = command(c, { type: "project", id });
    assert.equal(earnedTitle(advance(active, c.at + ms - 1), id), false);
    const free = advance(c, c.at + ms);
    const done = advance(active, c.at + ms);
    assert.equal(earnedTitle(done, id), true);
    assert.equal(done.harvest, free.harvest);
    assert.equal(done.projects?.active, null);
    assert.equal(
      done.stock.meat,
      c.stock.meat + (ms / 1000) * (1e200 * 2 ** 70) * 0.75,
    );
    const titled = command(done, { type: "title", id });
    c =
      id === "orbit"
        ? command(titled, { type: "emblem", enabled: true })
        : command(titled, { type: "world", id });
    assert.deepEqual(production(c), production(free));
  }
  const raw = exportSave(
    { id: "s", name: "Nacre", colony: c, version: 1 },
    c.at,
  );
  assert.deepEqual(parseBackup(raw).colony, c);
  assert.throws(() => command(c, { type: "world", id: "orbit" }));
  assert.throws(() => command(c, { type: "emblem", enabled: "false" }));
  assert.throws(() => command(c, { type: "world", id: ["galactic"] }));
  assert.throws(() => command(c, { type: "title", id: ["pioneer"] }));
  assert.throws(() => command(c, { type: "unlock" }));
});

test("projects require their own gross rate and resume automatically after a drop", () => {
  for (const [id, rate] of [
    ["hive", 1e150],
    ["orbit", 1e175],
    ["stellar", 1e200],
    ["galactic", 1e220],
  ] as const) {
    const c = mature();
    c.stock.metabolism = 80;
    const factor = 2 ** 80;
    c.stock.drone = rate / factor;
    const active = command(c, { type: "project", id });
    assert.equal(production(active).meat, rate * 0.75);
    const one = advance(active, 1000);
    assert.equal(one.projects?.elapsed[id], 1000);
    one.stock.drone /= 2;
    assert.throws(() =>
      command({ ...one, projects: undefined }, { type: "project", id }),
    );
    assert.equal(production(one).meat, rate / 2);
    const waited = advance(one, 100000000);
    assert.equal(waited.projects?.elapsed[id], 1000);
    assert.equal(
      waited.stock.meat,
      advance({ ...one, projects: undefined }, waited.at).stock.meat,
    );
    waited.stock.drone *= 2;
    assert.equal(advance(waited, waited.at + 1000).projects?.elapsed[id], 2000);
  }
});
test("an offline chain starts paying at the rate crossing and stops at completion", () => {
  const c = mature();
  c.stock.drone = 1e150;
  const active = command(c, hive);
  active.stock.drone = 0;
  active.stock.queen = 5e148;
  const atBoundary = advance(active, 10000);
  assert.equal(atBoundary.projects?.elapsed.hive ?? 0, 0);
  assert.equal(atBoundary.stock.meat, 5e150);
  const later = advance(active, 20000);
  assert.equal(later.projects?.elapsed.hive, 10000);
  assert.ok(Math.abs(later.stock.meat / 1.625e151 - 1) < 1e-14);
  const done = advance(active, 1810000);
  assert.equal(done.projects?.active, null);
  const whole = advance(active, 5000000);
  const parts = advance(advance(atBoundary, 1810000), 5000000);
  assert.ok(Math.abs(whole.stock.meat / parts.stock.meat - 1) < 1e-13);
  assert.equal(
    whole.harvest,
    advance({ ...active, projects: undefined }, 5000000).harvest,
  );
});
test("acknowledging a visible title preserves later awards, including across ascension and backups", () => {
  const c = mature();
  c.stock.swarmling = 10;
  const finished = advance(command(c, hive), durations.hive);
  assert.deepEqual(finished.unread, ["pioneer", "explorer", "hive"]);
  finished.stock.energy = 1000;
  const newRun = ascend(finished);
  const seen = command(newRun, {
    type: "dismiss",
    ids: ["pioneer", "explorer", "hive"],
  });
  assert.deepEqual(seen.unread, ["reborn"]);
  const raw = exportSave(
    { id: "a", name: "Vega", version: 0, colony: seen },
    newRun.at,
  );
  assert.deepEqual(parseBackup(raw).colony.unread, ["reborn"]);
  for (const invalid of [["reborn", "reborn"], ["invalid"], [1], "reborn"]) {
    const save = JSON.parse(raw);
    save.colony.unread = invalid;
    assert.throws(() => parseBackup(JSON.stringify(save)));
  }
});
test("unread notifications must refer to actual earned titles and valid funding rules", () => {
  const c = mature();
  for (const ids of [[], ["galactic"], ["pioneer", "pioneer"], "pioneer"])
    assert.throws(() => command(c, { type: "dismiss", ids }));
  const raw = exportSave(
    { id: "a", name: "Nova", version: 0, colony: command(c, hive) },
    0,
  );
  for (const change of [
    { unread: ["galactic"] },
    { projects: { active: "hive", elapsed: {}, rated: "yes" } },
  ]) {
    const backup = JSON.parse(raw);
    Object.assign(backup.colony, change);
    assert.throws(() => parseBackup(JSON.stringify(backup)));
  }
});
