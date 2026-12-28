import { colonyReader } from "../server/migration.ts";
import { start, advance } from "../game/model.ts";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openServer, type Options } from "../server/app.ts";
async function serve(file = ":memory:", options: Options = { refreshMs: 0 }) {
  const { app, db } = openServer(file, options);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("missing address");
  const request = async (path: string, cookie = "", body?: unknown) =>
    fetch("http://127.0.0.1:" + address.port + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return {
    request,
    close: () => {
      server.close();
      db.close();
    },
  };
}
async function joinGame(request: Awaited<ReturnType<typeof serve>>["request"]) {
  const result = await request("session", "", {});
  const cookie = result.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/);
  return { cookie: cookie.split(";")[0], player: await result.json() };
}
test("separate players see the same server-calculated rankings, surviving restart", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "colony-")),
    file = join(dir, "test.sqlite");
  let api = await serve(file);
  t.after(() => {
    api.close();
    rmSync(dir, { recursive: true });
  });
  const a = await joinGame(api.request),
    b = await joinGame(api.request);
  assert.notEqual(a.player.id, b.player.id);
  const action = { type: "buy", id: "drone", order: 2, version: 0 };
  const results = await Promise.all(
    [1, 2].map(() => api.request("action", a.cookie, action)),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    (
      await api.request("action", b.cookie, {
        type: "rename",
        name: "Orion",
        version: 0,
      })
    ).status,
    200,
  );
  await hatch(api, b.cookie, 1, 1);
  api.close();
  api = await serve(file);
  const board = await (await api.request("board", b.cookie)).json();
  assert.equal(board.total, 2);
  assert.equal(board.rows[0].id, a.player.id);
  assert.equal(board.rows[0].size, 2);
  assert.ok(board.rows[0].harvest > 0);
  assert.equal(board.rows[1].name, "Orion");
  assert.equal(board.you.rank, 2);
  assert.ok(!("stock" in board.rows[0]));
  const detail = await (
    await api.request("player/" + a.player.id, b.cookie)
  ).json();
  assert.equal(detail.stock.drone, 2);
  assert.ok(!("log" in detail));
  assert.ok(!JSON.stringify(detail).includes(a.cookie.split("=")[1]));
  assert.equal((await api.request("player/nobody", b.cookie)).status, 404);
  const saved = await (await api.request("session", a.cookie, {})).json();
  assert.equal(saved.colony.stock.drone, 2);
  assert.equal(saved.version, 1);
});
test("scores cannot be posted, invalid actions do not spend a revision", async (t) => {
  const api = await serve();
  t.after(api.close);
  assert.equal((await api.request("board")).status, 401);
  const { cookie } = await joinGame(api.request);
  for (const action of [
    { type: "rename", name: "<script>" },
    { type: "rename", name: 2 },
    { type: "buy", id: "queen", order: 1 },
    { type: "ascend" },
    { type: "score", harvest: 100 },
    { type: "buy", id: "drone", order: "2" },
  ]) {
    assert.equal(
      (await api.request("action", cookie, { ...action, version: 0 })).status,
      400,
    );
  }
  assert.equal(
    (
      await api.request("action", cookie, {
        type: "buy",
        id: "drone",
        order: 1,
        version: 0,
      })
    ).status,
    200,
  );
});
test("ranked 50% hatches use the resources at purchase time", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const api = await serve();
  t.after(api.close);
  const { cookie } = await joinGame(api.request);
  await hatch(api, cookie, 3);
  now += 30000;
  const result = await api.request("action", cookie, {
    type: "buy",
    id: "drone",
    order: "half",
    version: 1,
  });
  assert.equal(result.status, 200);
  const { colony } = await result.json();
  assert.equal(colony.stock.drone, 7);
  assert.equal(colony.stock.meat, 55);
});
test("ranked ascensions require the full server-calculated energy each run", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const api = await serve();
  t.after(api.close);
  const { cookie } = await joinGame(api.request);
  let version = 0;
  const action = (body: object) =>
    api.request("action", cookie, { ...body, version });
  for (let run = 1; run <= 2; run++) {
    for (const id of ["drone", "swarmling", "nexus"]) {
      const result = await action({
        type: "buy",
        id,
        order: id === "drone" ? 3 : 1,
      });
      assert.equal(result.status, 200);
      version++;
      now += id === "nexus" ? 2_857_142 : 300_000;
    }
    const early = await action({
      type: "ascend",
      energy: 1e200,
      ascensions: 0,
    });
    assert.equal(early.status, 400);
    now++;
    if (run === 2) {
      // At 0.7/s the second run must reach 2,600 energy.
      assert.equal((await action({ type: "ascend" })).status, 400);
      now += 857_143;
    }
    const result = await action({ type: "ascend" });
    assert.equal(result.status, 200);
    const player = await result.json();
    assert.equal(player.version, ++version);
    assert.equal(player.colony.ascensions, run);
    assert.equal(player.colony.stock.energy, 0);
  }
});

test("polling never creates a player, ranks are compact and names are unique", async (t) => {
  const api = await serve();
  t.after(api.close);
  assert.equal((await api.request("session")).status, 401);
  const a = await joinGame(api.request);
  const b = await joinGame(api.request);
  assert.equal((await api.request("session", a.cookie)).status, 200);
  assert.equal(
    (
      await api.request("action", b.cookie, {
        type: "rename",
        name: a.player.name.toLowerCase(),
        version: 0,
      })
    ).status,
    400,
  );
  await hatch(api, a.cookie);
  await hatch(api, b.cookie);
  const board = await (await api.request("board", a.cookie)).json();
  assert.equal(board.total, 2);
  const session = await (await api.request("session", a.cookie)).json();
  assert.equal(session.rank, board.you.rank);
});
test("the board is paged, searchable and ranked by any metric on the server", async (t) => {
  const api = await serve();
  t.after(api.close);
  const players = [];
  for (let i = 0; i < 4; i++) players.push(await joinGame(api.request));
  const [first, , , last] = players;
  await api.request("action", first.cookie, {
    type: "rename",
    name: "Zephyr",
    version: 0,
  });
  await api.request("action", last.cookie, {
    type: "buy",
    id: "drone",
    order: 3,
    version: 0,
  });
  await hatch(api, first.cookie, 1, 1);
  await hatch(api, players[1].cookie);
  await hatch(api, players[2].cookie);
  const page = await (
    await api.request("board?metric=size&limit=2", first.cookie)
  ).json();
  assert.equal(page.metric, "size");
  assert.equal(page.total, 4);
  assert.equal(page.rows.length, 2);
  assert.equal(page.rows[0].id, last.player.id);
  assert.equal(page.leader.id, last.player.id);
  assert.ok(page.you.rank >= 1);
  const found = await (
    await api.request("board?q=zeph&metric=bogus", last.cookie)
  ).json();
  assert.equal(found.metric, "harvest");
  assert.deepEqual(
    found.rows.map((r: { name: string }) => r.name),
    ["Zephyr"],
  );
});
test("standings refresh on a timer instead of on every purchase", async (t) => {
  const api = await serve(":memory:", { refreshMs: 60000 });
  t.after(api.close);
  const a = await joinGame(api.request);
  const b = await joinGame(api.request);
  const before = await (await api.request("board", a.cookie)).json();
  await api.request("action", b.cookie, {
    type: "buy",
    id: "drone",
    order: 3,
    version: 0,
  });
  const after = await (await api.request("board?metric=size", a.cookie)).json();
  assert.ok(after.rows.every((r: { size: number }) => r.size === 0));
  assert.equal(after.total, before.total);
});
test("new colonies are limited per network", async (t) => {
  const api = await serve(":memory:", { refreshMs: 0, signupsPerHour: 2 });
  t.after(api.close);
  await joinGame(api.request);
  await joinGame(api.request);
  const third = await api.request("session", "", {});
  assert.equal(third.status, 429);
  assert.equal(third.headers.get("set-cookie"), null);
});
test("unrecognized metric names consistently select lifetime biomass", async (t) => {
  const api = await serve();
  t.after(api.close);
  const { cookie } = await joinGame(api.request);
  for (const key of ["constructor", "toString", "unknown"]) {
    const res = await api.request("board?metric=" + key, cookie);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).metric, "harvest");
  }
});
test("oversized actions get a client error without changing the colony", async (t) => {
  const api = await serve();
  t.after(api.close);
  const { cookie } = await joinGame(api.request);
  const res = await api.request("action", cookie, {
    version: 0,
    type: "rename",
    name: "x".repeat(2100),
  });
  assert.equal(res.status, 413);
  assert.equal(
    (await (await api.request("session", cookie)).json()).version,
    0,
  );
});
test("an order from an old tab cannot spend another colony's matching revision", async (t) => {
  const api = await serve();
  t.after(api.close);
  const a = await joinGame(api.request),
    b = await joinGame(api.request);
  const order = {
    type: "buy",
    id: "drone",
    order: 1,
    version: 0,
    playerId: a.player.id,
  };
  const misplaced = await api.request("action", b.cookie, order);
  const saved = await (await api.request("session", b.cookie)).json();
  assert.equal(saved.colony.stock.drone, 0);
  assert.equal(saved.version, 0);
  assert.equal(misplaced.status, 409);
  assert.equal((await api.request("action", a.cookie, order)).status, 200);
});

test("a one-time code signs in a second browser without replacing either colony", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "devices-"));
  const file = join(dir, "test.sqlite");
  let api = await serve(file);
  t.after(() => {
    api.close();
    rmSync(dir, { recursive: true });
  });
  const a = await joinGame(api.request);
  const b = await joinGame(api.request);
  const playerId = a.player.id;
  const issue = await api.request("devices/code", a.cookie, { playerId });
  assert.equal(issue.status, 200);
  assert.equal(issue.headers.get("cache-control"), "no-store");
  const { code } = await issue.json();
  assert.match(code, /^[0-9A-F]{4}(-[0-9A-F]{4}){2}$/);
  const body = {
    playerId: b.player.id,
    code: code.toLowerCase().replaceAll("-", " "),
  };
  const attempts = await Promise.all(
    [1, 2].map(() => api.request("devices/signin", b.cookie, body)),
  );
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 400]);
  const cookie = attempts.find((r) => r.ok)!.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  const link = cookie.split(";")[0];
  const both = b.cookie + "; " + link;
  api.close();
  api = await serve(file);
  const signedIn = await (await api.request("session", both)).json();
  assert.equal(signedIn.id, playerId);
  assert.equal(signedIn.linked, true);
  assert.equal(
    (await api.request("devices/signin", both, { playerId, code })).status,
    409,
  );
  assert.equal(
    (await api.request("devices/revoke", both, { playerId })).status,
    409,
  );
  const order = { type: "buy", id: "drone", order: 2, version: 0, playerId };
  const purchase = await (await api.request("action", both, order)).json();
  assert.equal(purchase.linked, true);
  assert.equal((await api.request("action", a.cookie, order)).status, 409);
  const original = await (await api.request("session", a.cookie)).json();
  assert.equal(original.colony.stock.drone, 2);
  assert.equal(original.linked, false);
  assert.equal(
    (await (await api.request("board", both)).json()).you.id,
    playerId,
  );
  const logout = await api.request("devices/signout", both, { playerId });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("set-cookie")!, /Expires=Thu, 01 Jan 1970/);
  assert.equal((await api.request("session", link)).status, 401);
  assert.equal(
    (await (await api.request("session", both)).json()).id,
    b.player.id,
  );
  assert.equal(
    (await api.request("devices/signin", b.cookie, body)).status,
    400,
  );
});

test("codes expire, rotate and are revoked together with linked sessions", async (t) => {
  const api = await serve();
  t.after(api.close);
  const a = await joinGame(api.request),
    b = await joinGame(api.request);
  const playerId = a.player.id;
  const issue = async () =>
    (await (await api.request("devices/code", a.cookie, { playerId })).json())
      .code;
  const signin = (code: unknown) =>
    api.request("devices/signin", b.cookie, { playerId: b.player.id, code });
  assert.equal(
    (await api.request("devices/code", "", { playerId })).status,
    401,
  );
  assert.equal(
    (await api.request("devices/code", b.cookie, { playerId })).status,
    409,
  );
  assert.equal(
    (await api.request("devices/signout", a.cookie, { playerId })).status,
    409,
  );
  const first = await issue();
  const second = await issue();
  for (const invalid of [first, null, {}, "bad"]) {
    const rejected = await signin(invalid);
    assert.equal(rejected.status, 400);
    assert.equal(rejected.headers.get("set-cookie"), null);
  }
  assert.equal(
    (await api.request("devices/signin", a.cookie, { playerId, code: second }))
      .status,
    400,
  );
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 300000);
  assert.equal((await signin(second)).status, 400);
  const code = await issue();
  assert.equal(
    (await api.request("devices/signin", b.cookie, { playerId, code })).status,
    409,
  );
  const joined = await signin(code);
  const cookie = joined.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await api.request("session", cookie)).status, 200);
  const pending = await issue();
  assert.equal(
    (await api.request("devices/revoke", a.cookie, { playerId })).status,
    200,
  );
  assert.equal((await api.request("session", cookie)).status, 401);
  assert.equal((await signin(pending)).status, 400);
  assert.equal((await api.request("session", a.cookie)).status, 200);
});

test("linked sessions expire on the server and sign-in attempts are limited", async (t) => {
  const api = await serve();
  t.after(api.close);
  const a = await joinGame(api.request),
    b = await joinGame(api.request);
  const { code } = await (
    await api.request("devices/code", a.cookie, { playerId: a.player.id })
  ).json();
  const signin = () =>
    api.request("devices/signin", b.cookie, { playerId: b.player.id, code });
  const result = await signin();
  const link = result.headers.get("set-cookie")!.split(";")[0];
  for (let i = 1; i < 10; i++) assert.equal((await signin()).status, 400);
  const rejected = await signin();
  assert.equal(rejected.status, 429);
  assert.equal(rejected.headers.get("set-cookie"), null);
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 365 * 86400000);
  assert.equal((await api.request("session", link)).status, 401);
  assert.equal((await api.request("session", a.cookie)).status, 200);
  assert.equal((await api.request("devices/code", a.cookie)).status, 409);
});

test("independent databases keep separate cookies and adopt only their own legacy sessions", async (t) => {
  const a = await serve(),
    b = await serve();
  t.after(a.close);
  t.after(b.close);
  const first = await joinGame(a.request);
  const second = await joinGame(b.request);
  const name = (cookie: string) => cookie.split("=")[0];
  assert.notEqual(name(first.cookie), name(second.cookie));
  const cookies = second.cookie + "; " + first.cookie;
  assert.equal(
    (await (await a.request("session", cookies)).json()).id,
    first.player.id,
  );
  assert.equal(
    (await (await b.request("session", cookies)).json()).id,
    second.player.id,
  );
  const legacy = "swarm=" + first.cookie.split("=")[1];
  assert.equal(
    (await b.request("session", legacy)).headers.get("set-cookie"),
    null,
  );
  const empty = name(first.cookie) + "=; " + legacy;
  assert.equal((await a.request("session", empty)).status, 401);
  const migrated = await a.request("session", legacy);
  assert.equal(migrated.headers.get("set-cookie")?.split(";")[0], first.cookie);
  const { code } = await (
    await a.request("devices/code", first.cookie, { playerId: first.player.id })
  ).json();
  const home = await joinGame(a.request);
  const linked = await a.request("devices/signin", home.cookie, {
    playerId: home.player.id,
    code,
  });
  const device = linked.headers.get("set-cookie")!.split(";")[0];
  const oldPair =
    "swarm_device=" +
    device.split("=")[1] +
    "; swarm=" +
    home.cookie.split("=")[1];
  const upgrade = await a.request("session", oldPair);
  assert.equal((await upgrade.json()).id, first.player.id);
  assert.deepEqual(
    upgrade.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .sort(),
    [home.cookie, device].sort(),
  );
  const logout = await a.request("devices/signout", device, {
    playerId: first.player.id,
  });
  assert.equal(name(logout.headers.get("set-cookie")!), name(device));
  assert.equal(
    (await (await a.request("session", oldPair)).json()).id,
    home.player.id,
  );
});

test("a fresh browser can link at the signup limit without adding a player", async (t) => {
  const api = await serve(":memory:", { refreshMs: 0, signupsPerHour: 1 });
  t.after(api.close);
  const { player, cookie } = await joinGame(api.request);
  const { code } = await (
    await api.request("devices/code", cookie, { playerId: player.id })
  ).json();
  assert.equal((await api.request("session", "", {})).status, 429);
  const signin = (code: string) =>
    api.request("devices/signin", "", { code, playerId: null });
  assert.equal(
    (await api.request("devices/signin", cookie, { code, playerId: null }))
      .status,
    409,
  );
  await hatch(api, cookie);
  const login = await signin(code);
  assert.equal(login.status, 200);
  const link = login.headers.get("set-cookie")!.split(";")[0];
  const board = await (await api.request("board", link)).json();
  assert.equal(board.total, 1);
  assert.equal(board.you.id, player.id);
  assert.equal((await api.request("session", "", {})).status, 429);
  for (let i = 1; i < 10; i++) assert.equal((await signin(code)).status, 400);
  assert.equal((await signin(code)).status, 429);
});

test("only the current issuance is visible until use, revocation or expiry", async (t) => {
  const api = await serve();
  t.after(api.close);
  const { player, cookie } = await joinGame(api.request);
  const issue = async () =>
    (await api.request("devices/code", cookie, { playerId: player.id })).json();
  const current = async () =>
    (await api.request("devices/status", cookie)).json();
  const one = await issue();
  assert.ok(one.id);
  assert.deepEqual(await current(), { id: one.id });
  const two = await issue();
  assert.notEqual(one.id, two.id);
  assert.deepEqual(await current(), { id: two.id });
  await api.request("devices/signin", "", { code: two.code, playerId: null });
  assert.deepEqual(await current(), {});
  await issue();
  await api.request("devices/revoke", cookie, { playerId: player.id });
  assert.deepEqual(await current(), {});
  const last = await issue();
  t.mock.method(Date, "now", () => last.expires);
  assert.deepEqual(await current(), {});
});

type TestApi = Awaited<ReturnType<typeof serve>>;
async function hatch(api: TestApi, cookie: string, order = 1, version = 0) {
  const response = await api.request("action", cookie, {
    type: "buy",
    id: "drone",
    order,
    version,
  });
  assert.equal(response.status, 200);
  return response.json();
}

test("unplayed guests stay off the board and tied scores share positions without mixing up players", async (t) => {
  const api = await serve();
  t.after(api.close);
  const guests = await Promise.all(
    Array.from({ length: 6 }, () => joinGame(api.request)),
  );
  const board = async (i: number) =>
    (await api.request("board?metric=size&limit=1", guests[i].cookie)).json();
  assert.equal((await board(0)).total, 0);
  for (const [i, n] of [3, 3, 2, 1, 1].entries())
    await hatch(api, guests[i].cookie, n);
  for (const [i, position] of [1, 1, 3, 4, 4].entries()) {
    const page = await board(i);
    assert.equal(page.total, 5);
    assert.equal(page.you.rank, position);
    assert.equal(page.you.id, guests[i].player.id);
    assert.equal(page.rows.length, 1);
    assert.equal(
      page.next?.size,
      position === 1 ? undefined : page.you.size + 1,
    );
  }
  const middle = await board(2);
  assert.deepEqual(
    middle.nearby.map((r: { rank: number }) => r.rank),
    [1, 1, 3, 4, 4],
  );
  assert.equal((await board(5)).you, undefined);
  const session = await (await api.request("session", guests[5].cookie)).json();
  assert.equal(session.rank, 0);
  const privateRecord = await (
    await api.request("session", guests[0].cookie)
  ).json();
  assert.equal(privateRecord.colony.records.hatched, 3);
  const publicPlayer = await (
    await api.request("player/" + privateRecord.id, guests[1].cookie)
  ).json();
  assert.ok(!("records" in publicPlayer));
});

test("movement compares the selected metric with the same hour yesterday after restart", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "history-")),
    file = join(dir, "test.sqlite");
  let api = await serve(file);
  t.after(() => {
    api.close();
    rmSync(dir, { recursive: true });
  });
  const a = await joinGame(api.request),
    b = await joinGame(api.request);
  await hatch(api, a.cookie, 1);
  await hatch(api, b.cookie, 2);
  const board = async (metric = "size") =>
    (await api.request("board?metric=" + metric, a.cookie)).json();
  const now = Date.now();
  let time = now + 3600000;
  t.mock.method(Date, "now", () => time);
  assert.equal((await board()).you.change, undefined);
  time += 86400000;
  api.close();
  api = await serve(file);
  await hatch(api, a.cookie, 3, 1);
  const result = await board();
  assert.equal(result.you.change, 1);
  assert.equal(result.rows[1].change, -1);
  assert.equal((await board("energy")).you.change, 0);
  time += 3 * 86400000;
  assert.equal((await board()).you.change, undefined);
});

test("formerly tied legacy colonies keep earning above 1e200 across restarts", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "milestone-")),
    file = join(dir, "test.sqlite");
  let api = await serve(file);
  t.after(() => {
    api.close();
    rmSync(dir, { recursive: true });
  });
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const a = await joinGame(api.request),
    b = await joinGame(api.request);
  api.close();
  const db = new DatabaseSync(file);
  for (const [guest, drones] of [
    [a, 1e200],
    [b, 5e199],
  ] as const) {
    const c = guest.player.colony;
    delete c.records;
    c.stock.drone = drones;
    c.stock.meat = c.harvest = 1e200;
    db.prepare("UPDATE players SET state=? WHERE id=?").run(
      JSON.stringify(c),
      guest.player.id,
    );
  }
  db.close();
  api = await serve(file);
  const board = async () => (await api.request("board", b.cookie)).json();
  assert.equal((await board()).you.rank, 1);
  assert.equal((await board()).you.milestone, true);
  now += 1000;
  const standings = await board();
  assert.equal(standings.you.rank, 2);
  assert.equal(standings.you.harvest, 1.5e200);
  assert.equal(standings.next.harvest, 2e200);
  const result = await api.request("action", a.cookie, {
    type: "rename",
    name: "NovaPeak",
    version: 0,
  });
  assert.equal(result.status, 200);
  api.close();
  api = await serve(file);
  now += 1000;
  const { colony } = await (await api.request("session", a.cookie)).json();
  assert.equal(colony.harvest, 3e200);
  assert.equal(colony.stock.meat, 3e200);
  assert.equal(colony.records.partial, true);
  assert.equal(colony.records.peak, 1e200);
  assert.equal(colony.records.started, now - 2000);
});

test("renaming alone cannot move a colony out of a production tie", async (t) => {
  const base = Date.now();
  let now = base;
  t.mock.method(Date, "now", () => now);
  const api = await serve();
  t.after(api.close);
  const a = await joinGame(api.request),
    b = await joinGame(api.request);
  for (const p of [a, b]) await hatch(api, p.cookie, 3);
  now = base + 20001;
  assert.equal(
    (
      await api.request("action", a.cookie, {
        version: 1,
        type: "rename",
        name: "Comet",
      })
    ).status,
    200,
  );
  for (const elapsed of [21100, 46100, 66100]) {
    now = base + elapsed;
    const page = await (await api.request("board", b.cookie)).json();
    assert.equal(page.you.rank, 1);
    assert.equal(page.next, undefined);
    assert.equal(page.rows[1].rank, 1);
    assert.equal(page.rows[0].harvest, page.rows[1].harvest);
  }
});

test("old saves share one biomass cutover across reads and restarts", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "cutover-")),
    file = join(dir, "test.sqlite");
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let api = await serve(file);
  t.after(() => {
    api.close();
    rmSync(dir, { recursive: true });
  });
  const a = await joinGame(api.request),
    b = await joinGame(api.request),
    modern = await joinGame(api.request);
  api.close();
  const db = new DatabaseSync(file);
  // A pre-upgrade database has no cutover or history.
  const rows = db.prepare("SELECT * FROM players").all();
  db.exec("DROP TABLE IF EXISTS biomass_cutover; DROP TABLE rank_history");
  for (const row of rows) {
    const c = JSON.parse(String(row.state));
    const recent = row.id === modern.player.id;
    if (!recent) delete c.records;
    else c.at -= 1000;
    if (row.id === a.player.id) c.at -= 86400000;
    c.stock.drone = 1e200;
    c.stock.meat = c.harvest = recent ? 5e200 : 1e200;
    db.prepare("UPDATE players SET state=? WHERE id=?").run(
      JSON.stringify(c),
      row.id,
    );
  }
  db.close();
  api = await serve(file);
  api.close();
  now += 2000;
  api = await serve(file);
  const board = await (await api.request("board", a.cookie)).json();
  assert.equal(board.you.rank, 2);
  assert.equal(board.you.harvest, 3e200);
  assert.equal(board.rows[2].rank, 2);
  assert.equal(board.leader.harvest, 8e200);
  for (const guest of [a, b]) {
    const { colony, rank } = await (
      await api.request("session", guest.cookie)
    ).json();
    const detail = await (
      await api.request("player/" + guest.player.id, a.cookie)
    ).json();
    assert.equal(rank, 2);
    assert.equal(colony.harvest, 3e200);
    assert.equal(colony.stock.meat, 3e200);
    assert.equal(detail.harvest, 3e200);
  }
});

test("the first retained uncapped hour survives pruning and restarts", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "history-start-")),
    file = join(dir, "test.sqlite");
  const hour = 500000;
  let now = (hour + 2) * 3600000;
  t.mock.method(Date, "now", () => now);
  let api = await serve(file);
  t.after(() => {
    api.close();
    rmSync(dir, { recursive: true });
  });
  const a = await joinGame(api.request);
  api.close();
  const db = new DatabaseSync(file);
  db.exec("DROP TABLE IF EXISTS biomass_cutover");
  db.prepare("INSERT INTO rank_history VALUES(?,?)").run(hour, "[]");
  const c = a.player.colony;
  delete c.records;
  c.stock.drone = c.harvest = c.stock.meat = 1e200;
  c.at = (hour - 4) * 3600000;
  db.prepare("UPDATE players SET state=?").run(JSON.stringify(c));
  db.close();
  for (const h of [2, 48, 72]) {
    now = (hour + h) * 3600000;
    api = await serve(file);
    const body = await (await api.request("session", a.cookie)).json();
    assert.equal(body.colony.harvest, 1e200 + 1e200 * h * 3600);
    if (h !== 72) api.close();
  }
});

test("linked devices share server-timed projects and publish only equipped rewards", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const dir = mkdtempSync(join(tmpdir(), "projects-")),
    file = join(dir, "test.sqlite");
  let api = await serve(file);
  t.after(() => {
    api.close();
    rmSync(dir, { recursive: true });
  });
  const { player, cookie } = await joinGame(api.request);
  const action = (body: object, version = 0, from = cookie) =>
    api.request("action", from, { ...body, version });
  const start = { type: "project", id: "orbit", elapsed: 7200000 };
  assert.equal((await action(start)).status, 400);
  api.close();
  player.colony.harvest = 1e200;
  player.colony.stock.drone = 1e175;
  const db = new DatabaseSync(file);
  db.prepare("UPDATE players SET state=?").run(JSON.stringify(player.colony));
  db.close();
  api = await serve(file);
  assert.equal((await action(start)).status, 200);
  assert.equal((await action({ type: "title", id: "orbit" }, 1)).status, 400);
  const { code } = await (
    await api.request("devices/code", cookie, { playerId: player.id })
  ).json();
  const linked = await api.request("devices/signin", "", {
    code,
    playerId: null,
  });
  const second = linked.headers.get("set-cookie")!.split(";")[0];
  now += 7200000;
  const detail = await (
    await api.request("player/" + player.id, second)
  ).json();
  assert.ok(Math.abs(detail.stock.meat / (5400 * 1e175) - 1) < 1e-14);
  assert.ok(!("projects" in detail));
  const dressed = await (
    await action({ type: "title", id: "orbit" }, 1, second)
  ).json();
  assert.equal(dressed.colony.projects.active, null);
  assert.deepEqual(dressed.colony.unread, ["orbit"]);
  assert.equal(
    (await action({ type: "emblem", enabled: true }, 2)).status,
    200,
  );
  api.close();
  api = await serve(file);
  const board = await (await api.request("board", second)).json();
  assert.equal(board.you.title, "orbit");
  assert.equal(board.you.emblem, true);
  assert.equal(board.you.rate, 1e175);
  assert.ok(!("projects" in board.you));
  assert.equal(
    (await action({ type: "emblem", enabled: false }, 3, second)).status,
    200,
  );
  const spectator = await joinGame(api.request);
  const view = await (await api.request("board", spectator.cookie)).json();
  const publicPlayer = await (
    await api.request("player/" + player.id, spectator.cookie)
  ).json();
  for (const visible of [view.rows[0], view.leader, publicPlayer]) {
    assert.equal(visible.title, "orbit");
    assert.ok(!("emblem" in visible));
    assert.ok(!("unread" in visible));
  }
  assert.equal(
    (await action({ type: "dismiss", ids: ["bogus"] }, 4)).status,
    400,
  );
  assert.equal(
    (await action({ type: "dismiss", ids: ["orbit"] }, 4, second)).status,
    200,
  );
  const original = await (await api.request("session", cookie)).json();
  assert.deepEqual(original.colony.unread, []);
  assert.equal(original.colony.title, "orbit");
});

test("the ranked project cutover survives restart and preserves previously funded time", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const dir = mkdtempSync(join(tmpdir(), "rates-")),
    file = join(dir, "test.sqlite");
  let api = await serve(file);
  t.after(() => {
    api.close();
    rmSync(dir, { recursive: true });
  });
  const { player, cookie } = await joinGame(api.request);
  api.close();
  const db = new DatabaseSync(file);
  player.colony.harvest = 1e200;
  player.colony.stock.drone = 1;
  player.colony.at -= 900000;
  player.colony.projects = { active: "hive", elapsed: {} };
  db.prepare("UPDATE players SET state=?").run(JSON.stringify(player.colony));
  db.close();
  api = await serve(file);
  const read = async () =>
    (await (await api.request("session", cookie)).json()).colony;
  assert.equal((await read()).projects.elapsed.hive, 900000);
  now += 900000;
  api.close();
  api = await serve(file);
  const after = await read();
  assert.equal(after.projects.elapsed.hive, 900000);
  assert.equal(after.stock.meat, 35 + 675 + 900);
  const detail = await (
    await api.request("player/" + player.id, cookie)
  ).json();
  assert.equal(detail.stock.meat, after.stock.meat);
});

test("ranked Nexus income switches at deployment even across restarts", (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const c = start(now - 10000);
  delete c.nexusCurve;
  c.ascensions = 1;
  c.stock.nexus = 25;
  const state = JSON.stringify(c);
  assert.equal(colonyReader(db)(state).stock.energy, 50);
  now += 10000;
  assert.equal(advance(colonyReader(db)(state), now).stock.energy, 75);
});

test("ranked abilities use server time, private builds and the saved version", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const dir = mkdtempSync(join(tmpdir(), "abilities-")),
    file = join(dir, "test.sqlite");
  let api = await serve(file);
  t.after(() => {
    api.close();
    rmSync(dir, { recursive: true });
  });
  const { player, cookie } = await joinGame(api.request);
  const action = (body: object, version = 0) =>
    api.request("action", cookie, { ...body, version });
  const rush = { type: "ability", id: "frenzy", at: now + 1e8 };
  assert.equal((await action(rush)).status, 400);
  api.close();
  player.colony.ascensions = 10;
  Object.assign(player.colony.stock, { drone: 2, nexus: 4, meat: 4000 });
  const db = new DatabaseSync(file);
  db.prepare("UPDATE players SET state=?").run(JSON.stringify(player.colony));
  db.close();
  api = await serve(file);
  const growth = { type: "skill", id: "growth", order: "max", points: 5000 };
  const built = await (await action(growth)).json();
  assert.equal(built.colony.skills.growth, 10);
  assert.equal((await action(growth, 1)).status, 400);
  assert.equal((await action(rush, 1)).status, 200);
  assert.equal((await action(rush, 1)).status, 409);
  assert.equal((await action(rush, 2)).status, 400);
  const trade = await (
    await action(
      { type: "ability", id: "conversion", cost: 0, energy: 1e90 },
      2,
    )
  ).json();
  assert.equal(trade.colony.stock.meat, 3000);
  assert.equal(trade.colony.stock.energy, 12288);
  const board = await (await api.request("board", cookie)).json();
  assert.equal(board.you.rate, 8192);
  const detail = await (
    await api.request("player/" + player.id, cookie)
  ).json();
  assert.equal(detail.rate, 8192);
  for (const visible of [detail, board.you]) {
    assert.ok(!("skills" in visible));
    assert.ok(!("cooldowns" in visible));
  }
  api.close();
  now += 120000;
  api = await serve(file);
  const restored = await (await api.request("session", cookie)).json();
  assert.equal(restored.colony.cooldowns.frenzy, 360000);
  assert.equal(restored.colony.harvest, 4096 * 210);
  assert.equal(
    (await (await api.request("board", cookie)).json()).you.rate,
    4096,
  );
});
