import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, start } from "../game/model.ts";
import { scores, stats } from "../game/rank.ts";
import { projections } from "../server/projection.ts";

test("population crossings keep matching direct production until a save replaces a colony", async (t) => {
  let time = 1000;
  t.mock.method(Date, "now", () => time);
  const c = start(0);
  c.stock.nest = 1e200;
  c.stock.drone = 1;
  const s = { ...c, id: "a", name: "Atlas" };
  const colonies = new Map([[s.id, s]]);
  const board = projections(colonies, 0);
  for (const at of [1000, 2000, 5000, 86400000]) {
    time = at;
    const { rows } = await board();
    const expected = scores(stats({ ...s, ...advance(c, at) }));
    assert.equal(rows[0].harvest, expected.harvest);
    assert.equal(rows[0].size, expected.size);
    assert.equal(rows[0].rate, expected.rate);
  }
  const next = { ...s, ...start(time), harvest: 42 };
  colonies.set(s.id, next);
  assert.equal((await board()).rows[0].harvest, 42);
  assert.equal(c.stock.drone, 1);
});

test("cold builds yield to other work and keep concurrent saves for the next refresh", async (t) => {
  let elapsed = 0;
  t.mock.method(performance, "now", () => (elapsed += 10));
  const c = start(0);
  c.stock.drone = 1;
  const s = { ...c, id: "a", name: "Atlas" },
    b = { ...s, id: "b" };
  const colonies = new Map([
    [s.id, s],
    [b.id, b],
  ]);
  const board = projections(colonies, 0);
  let yielded = false;
  setImmediate(() => {
    yielded = true;
    colonies.set("b", { ...b, name: "Vega" });
  });
  const [first, second] = await Promise.all([board(), board()]);
  assert.ok(yielded);
  assert.equal(first, second);
  assert.equal(first.rows[1].name, "Atlas");
  assert.equal((await board()).rows[1].name, "Vega");
});

test("first ascension and fractional harvest still qualify after spending all drones", async () => {
  const entries = [
    { ...start(0), id: "a", name: "Atlas", ascensions: 1 },
    { ...start(0), id: "b", name: "Sol", harvest: 0.1 },
  ];
  const board = projections(new Map(entries.map((s) => [s.id, s])), 0);
  assert.deepEqual(
    (await board()).rows.map((s) => s.id),
    ["a", "b"],
  );
});
