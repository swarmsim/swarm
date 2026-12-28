// @vitest-environment jsdom
// jsdom does not implement the native dialog method.
HTMLDialogElement.prototype.showModal ??= function () {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function () {
  this.open = false;
};
import { expect, it, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { catalog, resources } from "../game/catalog.ts";
import {
  act,
  render,
  screen,
  fireEvent,
  cleanup,
  within,
  waitFor,
} from "@testing-library/react";
import { App } from "../src/App.tsx";
import { Board } from "../src/Board.tsx";
import {
  eta,
  Resources,
  useHatchQuantity,
  Workshop as WorkshopView,
} from "../src/Colony.tsx";
import { ascend, advance, buy, start } from "../game/model.ts";
import { rank, stats, format, short, type Metric } from "../game/rank.ts";
import { detectLanguage, setLanguage } from "../src/i18n.ts";
import type { Standing } from "../game/protocol.ts";
function Workshop(
  props: Omit<React.ComponentProps<typeof WorkshopView>, "batch">,
) {
  const batch = useHatchQuantity();
  return <WorkshopView {...props} batch={batch} />;
}
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setLanguage("en");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const { log: _a, ...mine } = start(0);
const { log: _b, ...theirs } = buy(start(0), "drone", 2);
const me: Standing = { id: "a", name: "Orion", ...mine };
const other: Standing = { id: "b", name: "Lyra", ...theirs };
// A stand-in for the server's paged board and player lookup.
function backend(players: Standing[], path: string) {
  if (path.startsWith("/api/player/"))
    return stats(players.find((p) => path.endsWith("/" + p.id))!);
  const params = new URL(path, "http://test").searchParams;
  const metric = (params.get("metric") || "harvest") as Metric;
  const q = (params.get("q") || "").toLowerCase();
  const rows = rank(players, metric).map((p, i) => ({ ...p, rank: i + 1 }));
  return {
    metric,
    total: rows.length,
    leader: rows[0],
    you: rows.find((r) => r.id === "a"),
    rows: rows.filter((r) => r.name.toLowerCase().includes(q)),
  };
}
it("compares server players, searches without renumbering and changes rankings", async () => {
  const fetch = vi.fn(async (path: string) =>
    Response.json(backend([me, other], path)),
  );
  vi.stubGlobal("fetch", fetch);
  render(<Board id="a" />);
  expect(await screen.findByText("#1")).toBeTruthy();
  press("Swarm size");
  expect(await screen.findByText("#2")).toBeTruthy();
  expect(fetch).toHaveBeenCalledWith(
    expect.stringContaining("metric=size"),
    expect.anything(),
  );
  press("Lyra");
  const detail = within(await screen.findByRole("dialog"));
  expect(await detail.findByText("Drones")).toBeTruthy();
  expect(detail.getAllByText("2").length).toBeGreaterThan(0);
  press("Close");
  const search = screen.getByLabelText("Find a player");
  fireEvent.change(search, { target: { value: "orio" } });
  await waitFor(() => expect(screen.queryByText("Lyra")).toBeNull());
  expect(
    within(await screen.findByRole("row", { name: /Orion/ })).getByText("2"),
  ).toBeTruthy();
  fireEvent.change(search, { target: { value: "none" } });
  expect(await screen.findByText(/No players/)).toBeTruthy();
});
it("shows a distinct portrait for every resource and workshop item", () => {
  const c = start(0);
  for (const { id } of catalog) c.stock[id] = 1;
  const { container } = render(
    <>
      <Resources c={c} />
      <Workshop c={c} act={vi.fn()} busy={false} />
    </>,
  );
  const portraits = new Set<string>();
  function checkPortrait(id: string, selector: string) {
    const src = container.querySelector(selector)?.getAttribute("src");
    expect(src, id).toBeTruthy();
    const data = readFileSync(`public${src}`, "base64");
    expect(portraits.has(data), id).toBe(false);
    portraits.add(data);
  }
  for (const id of resources) checkPortrait(id, `.resource.${id} img`);
  for (const group of ["Units", "Structures", "Upgrades"]) {
    press(group);
    for (const { id } of catalog.filter((item) => item.group === group)) {
      checkPortrait(id, `#${id} .portrait img`);
    }
  }
});
it("previews batch costs, upgrades and structures", () => {
  const action = vi.fn();
  const c = start(0);
  c.stock.meat = 1500;
  c.stock.drone = 10;
  render(<Workshop c={c} act={action} busy={false} />);
  expect(screen.getByText("Needs 90 more drones")).toBeTruthy();
  expect(screen.getByText("Ready in ~9h")).toBeTruthy();
  expect(screen.getByText("Next goal")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "×100" })).toBeNull();
  press("50%");
  expect(screen.getByText("50 Biomass")).toBeTruthy();
  press("Hatch 5 Drones");
  expect(action).toHaveBeenCalledWith({
    type: "buy",
    id: "drone",
    order: "half",
  });
  press("×10");
  press("Hatch 10 Drones");
  expect(action).toHaveBeenCalledWith({ type: "buy", id: "drone", order: 10 });
  press("Upgrades");
  press("Upgrade 1 Metabolism");
  expect(action).toHaveBeenCalledWith({
    type: "buy",
    id: "metabolism",
    order: 1,
  });
  press("Structures");
  press("Build 1 Hatchery");
  expect(action).toHaveBeenCalledWith({
    type: "buy",
    id: "hatchery",
    order: 1,
  });
  press("Units");
  expect(
    screen.getByRole("button", { name: "×10", pressed: true }),
  ).toBeTruthy();
});
it("plays from a server session through hatching, navigation and settings", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  let colony = start(0);
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path.startsWith("/api/board"))
      return Response.json(backend([me], path));
    if (path === "/api/action") {
      const action = JSON.parse(String(init.body));
      if (action.type === "buy") colony = buy(colony, action.id, action.order);
    }
    return Response.json({
      id: "a",
      name: "Orion",
      colony,
      version: 0,
      rank: 1,
    });
  });
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Expand scenery");
  press("Collapse scenery");
  press("Max");
  press("Hatch 3 Drones");
  expect(await screen.findByText("Hatched 3 drones")).toBeTruthy();
  press("Evolution");
  expect(
    screen.getByRole("button", { name: "Ascend" }).hasAttribute("disabled"),
  ).toBe(true);
  press("Leaderboard");
  expect(await screen.findByText(/first colony/)).toBeTruthy();
  press("Settings");
  expect(screen.queryByText("Export save")).toBeNull();
  expect(screen.queryByText("Import save")).toBeNull();
  expect(screen.queryByText("Reset save")).toBeNull();
  press("Save name");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
it("limits GPU instance counts and moves the flock between frames", async () => {
  const { flock } = await import("../src/flight.ts");
  const {
    fly,
    meshes: [bodies, wings],
  } = flock();
  fly(0, 4, 0);
  const first = bodies.instanceMatrix.array.slice();
  expect(bodies.count).toBe(8);
  fly(1, 4, 1e100);
  expect(bodies.count).toBe(90);
  expect(wings.count).toBe(180);
  expect(bodies.instanceMatrix.array).not.toEqual(first);
  expect(wings.instanceMatrix.array.every(Number.isFinite)).toBe(true);
});
it("still supports play when WebGL is unavailable and reports a stale action", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  const get = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue(null);
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/api/action") return new Response(null, { status: 409 });
    return Response.json({
      id: "a",
      name: "Orion",
      colony: start(1),
      version: 1,
      rank: 1,
    });
  });
  render(<App />);
  await waitFor(() => expect(get).toHaveBeenCalled());
  press("Hatch 1 Drone");
  expect((await screen.findByRole("alert")).textContent).toContain(
    "another tab",
  );
  expect(screen.getByRole("heading", { name: "Drone 0" })).toBeTruthy();
  get.mockRestore();
});
function serveColony(initial: ReturnType<typeof start>) {
  let colony = initial;
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path === "/api/action") {
      const action = JSON.parse(String(init.body));
      if (action.type === "buy") colony = buy(colony, action.id, action.order);
    }
    return Response.json({ id: "a", name: "Orion", colony, version: 0 });
  });
}
it("keeps the hatch quantity across page changes even when storage is full", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  serveColony(start(0));
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("×10");
  press("Evolution");
  press("Colony");
  expect(
    screen.getByRole("button", { name: "×10", pressed: true }),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "Hatch 10 Drones" })).toBeTruthy();
});
it("restores only supported hatch quantities and remembers switching back to ×1", async () => {
  serveColony(start(0));
  localStorage.setItem("hatchQuantity", "100");
  async function openWithQuantity(name: string) {
    const view = render(<App />);
    await screen.findByRole("button", { name, pressed: true });
    return view;
  }
  const first = await openWithQuantity("×1");
  press("50%");
  first.unmount();
  const second = await openWithQuantity("50%");
  press("×1");
  second.unmount();
  await openWithQuantity("×1");
});
const hint = () => screen.queryByRole("note")?.textContent ?? "";
it("guides a new player one hint at a time and can be switched off", async () => {
  serveColony(start(0));
  render(<App />);
  await screen.findByText("Vesper Prime");
  expect(hint()).toContain("Drones gather biomass");
  expect(
    screen.getByRole("button", { name: "Hatch 1 Drone" }).className,
  ).toContain("guided");
  expect(screen.getAllByRole("note")).toHaveLength(1);
  press("Hatch 1 Drone");
  await waitFor(() => expect(hint()).toContain("in bulk"));
  expect(screen.getByLabelText("Hatch quantity").className).toContain("guided");
  press("×1");
  expect(hint()).toContain("in bulk");
  press("×10");
  await waitFor(() => expect(hint()).toContain("Queens hatch drones"));
  // The queen is unaffordable, so its button is not highlighted yet.
  expect(
    screen.getByRole("button", { name: /Hatch \d+ Queens?/ }).className,
  ).not.toContain("guided");
  press("Dismiss hint");
  await waitFor(() => expect(hint()).toContain("Swarmlings"));
  press("Settings");
  const toggle = screen.getByLabelText("Beginner hints");
  expect((toggle as HTMLInputElement).checked).toBe(true);
  fireEvent.click(toggle);
  expect(screen.queryByRole("note")).toBeNull();
  expect(JSON.parse(localStorage.getItem("guide")!).off).toBe(true);
  // Turning hints back on replays them from the first unfinished step.
  fireEvent.click(toggle);
  await waitFor(() => expect(hint()).toContain("in bulk"));
});
it("points to hints on other tabs and pages", async () => {
  const { lessons } = await import("../src/guide.ts");
  const complete = vi.fn(),
    openEvolution = vi.fn();
  const guide = (id: string) => ({
    lesson: lessons.find((l) => l.id === id),
    enabled: true,
    complete,
    toggle: vi.fn(),
  });
  const c = start(0);
  c.stock.meat = 300;
  const view = render(
    <Workshop
      c={c}
      act={vi.fn()}
      busy={false}
      guide={guide("hatchery")}
      openEvolution={openEvolution}
    />,
  );
  expect(screen.queryByText("Next goal")).toBeNull();
  expect(screen.getByLabelText("Has a hint")).toBeTruthy();
  press("Hatcheries grow more larvae. Open Structures");
  expect(hint()).toContain("Hatcheries grow more larvae");
  expect(
    screen.getByRole("button", { name: "Build 1 Hatchery" }).className,
  ).toContain("guided");
  press("Dismiss hint");
  expect(complete).toHaveBeenCalledWith("hatchery");
  view.rerender(
    <Workshop
      c={c}
      act={vi.fn()}
      busy={false}
      guide={guide("evolution")}
      openEvolution={openEvolution}
    />,
  );
  press("Energy lets you ascend. Open Evolution");
  expect(openEvolution).toHaveBeenCalled();
});
it("stays quiet for players who already ascended", async () => {
  serveColony({ ...start(0), ascensions: 1 });
  render(<App />);
  await screen.findByText("Vesper Prime");
  await waitFor(() =>
    expect(JSON.parse(localStorage.getItem("guide")!).done).toHaveLength(8),
  );
  expect(screen.queryByRole("note")).toBeNull();
});

const browserLanguages = (...tags: string[]) =>
  vi.spyOn(navigator, "languages", "get").mockReturnValue(tags);
it("picks the first supported browser language unless the player chose one", () => {
  browserLanguages("de-AT", "en");
  expect(detectLanguage()).toBe("de");
  browserLanguages("fr-FR", "de");
  expect(detectLanguage()).toBe("de");
  browserLanguages("fr-FR", "es");
  expect(detectLanguage()).toBe("en");
  localStorage.setItem("language", "en");
  browserLanguages("de-DE");
  expect(detectLanguage()).toBe("en");
  vi.restoreAllMocks();
});
it("plays in German and remembers a switch to English", async () => {
  browserLanguages("de-DE");
  setLanguage(detectLanguage());
  vi.restoreAllMocks();
  serveColony(start(0));
  render(<App />);
  await screen.findByText("Vesper Prime");
  expect(document.documentElement.lang).toBe("de");
  expect(hint()).toContain("Drohnen ernten Biomasse");
  expect(screen.getByRole("button", { name: /Kolonie/ })).toBeTruthy();
  press("1 Drohne brüten");
  await waitFor(() => expect(hint()).toContain("mehr brüten"));
  expect(format(1234.5, 1)).toBe("1.234,5");
  expect(format(2_345_678)).toBe("2,34\u00a0Mio.");
  expect(short(141_923_456)).toBe("141\u00a0Mio.");
  press("Einstellungen");
  fireEvent.change(screen.getByLabelText("Sprache"), {
    target: { value: "en" },
  });
  await waitFor(() => expect(hint()).toContain("in bulk"));
  expect(screen.getByRole("button", { name: /Colony/ })).toBeTruthy();
  expect(localStorage.getItem("language")).toBe("en");
  expect(document.documentElement.lang).toBe("en");
  expect(format(2_345_678)).toBe("2.34M");
  // The saved choice outranks the browser on the next visit.
  browserLanguages("de-DE");
  expect(detectLanguage()).toBe("en");
});
it("explains why a tiny batch cannot be hatched at a huge population", () => {
  const c = start(0);
  c.stock.drone = 1e17;
  render(<Workshop c={c} act={vi.fn()} busy={false} />);
  expect(
    screen
      .getByRole("button", { name: "Hatch 1 Drone" })
      .hasAttribute("disabled"),
  ).toBe(true);
  expect(screen.getByText("Batch too small for this population")).toBeTruthy();
});
it("never labels an old rank with a new metric if loading fails", async () => {
  vi.stubGlobal("fetch", async (path: string) =>
    path.includes("metric=size")
      ? new Response(null, { status: 503 })
      : Response.json(backend([me, other], path)),
  );
  render(<Board id="a" />);
  await screen.findByText("#1");
  press("Swarm size");
  expect(screen.queryByText("#1")).toBeNull();
  expect(await screen.findByRole("alert")).toBeTruthy();
  press("Lifetime biomass");
  expect(await screen.findByText("#1")).toBeTruthy();
});
it("does not call a newcomer first while the cached page still has one other player", async () => {
  vi.stubGlobal("fetch", async (path: string) =>
    Response.json(backend([other], path)),
  );
  render(<Board id="a" />);
  await screen.findByText("Lyra");
  expect(screen.queryByText(/first colony/)).toBeNull();
});
it("refreshes both sides of an open comparison every five seconds", async () => {
  vi.useFakeTimers();
  let players = [me, other];
  vi.stubGlobal("fetch", async (path: string) =>
    Response.json(backend(players, path)),
  );
  render(<Board id="a" />);
  const advanceTime = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  await advanceTime(1);
  press("Lyra");
  await advanceTime(1);
  const detail = within(screen.getByRole("dialog"));
  expect(detail.getByText("Lyra")).toBeTruthy();
  players = [
    { ...me, harvest: 734 },
    { ...other, name: "Vega" },
  ];
  await advanceTime(5000);
  expect(detail.queryByText("Vega")).toBeTruthy();
  expect(detail.getByText("734")).toBeTruthy();
});
it("lets an ascended player opt back into hints on the first visit", async () => {
  serveColony({ ...start(0), ascensions: 1 });
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Settings");
  const hints = screen.getByLabelText("Beginner hints") as HTMLInputElement;
  expect(hints.checked).toBe(false);
  fireEvent.click(hints);
  expect(hints.checked).toBe(true);
  expect(hint()).toContain("Drones gather biomass");
});
it("ignores an invalid saved language", () => {
  localStorage.setItem("language", "constructor");
  browserLanguages("de-DE");
  expect(detectLanguage()).toBe("de");
});
it("keeps settings usable when browser storage is blocked", async () => {
  const denied = () => {
    throw new DOMException("Access denied", "SecurityError");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(denied);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(denied);
  browserLanguages("en");
  setLanguage(detectLanguage());
  serveColony(start(0));
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Settings");
  fireEvent.click(screen.getByLabelText("Beginner hints"));
  expect(hint()).toBe("");
  fireEvent.change(screen.getByLabelText("Language"), {
    target: { value: "de" },
  });
  expect(screen.getByLabelText("Sprache")).toBeTruthy();
});
it("ties orders to the displayed colony and translates an existing error after switching language", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  let order;
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path === "/api/action") {
      order = JSON.parse(String(init.body));
      return Response.json(
        { error: "That name is already in use." },
        { status: 400 },
      );
    }
    return Response.json({
      id: "a",
      name: "Orion",
      colony: start(0),
      version: 0,
    });
  });
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Settings");
  press("Save name");
  expect((await screen.findByRole("alert")).textContent).toContain(
    "already in use",
  );
  fireEvent.change(screen.getByLabelText("Language"), {
    target: { value: "de" },
  });
  expect(screen.getByRole("alert").textContent).toContain("bereits vergeben");
  expect(order).toMatchObject({ playerId: "a", version: 0 });
});
it("reports signup limits instead of saying the server is down", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("fetch", async () =>
    Response.json(
      { error: "Too many new colonies from this network. Try later." },
      { status: 429 },
    ),
  );
  render(<App />);
  await act(async () => {});
  expect(screen.queryByText(/Too many new colonies/)).toBeTruthy();
});
it.each(["changed", "expired"])(
  "prevents orders after a %s session",
  async (condition) => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const session = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ id: "a", name: "Orion", colony: start(0), version: 3 }),
      )
      .mockResolvedValueOnce(
        condition === "changed"
          ? Response.json({
              id: "b",
              name: "Lyra",
              colony: start(0),
              version: 0,
            })
          : new Response(null, { status: 401 }),
      );
    vi.stubGlobal("fetch", session);
    render(<App />);
    await screen.findByText("Vesper Prime");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.queryByText(/Reload/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Hatch 1 Drone" })).toBeNull();
    expect(session.mock.calls[1][1].method).toBe("GET");
  },
);
it("takes the nest goal to its cost even before the first queen", () => {
  const c = start(0);
  Object.assign(c.stock, {
    drone: 12,
    swarmling: 1,
    hatchery: 1,
    metabolism: 1,
    nexus: 1,
    expansion: 1,
  });
  render(<Workshop c={c} act={vi.fn()} busy={false} />);
  press("50%");
  press("Structures");
  fireEvent.click(screen.getByText("Hatch a nest"));
  expect(screen.queryByRole("heading", { name: "Nest 0" })).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "50%", pressed: true }),
  ).toBeTruthy();
});
it("respects disabled animations when scrolling to a goal", async () => {
  serveColony(start(0));
  const scroll = vi.fn();
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = scroll;
  try {
    render(<App />);
    await screen.findByText("Vesper Prime");
    fireEvent.click(
      screen.getByText("Claim new territory", {
        exact: false,
        selector: ".goals button > span:first-child",
      }),
    );
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    expect(scroll.mock.calls[0][0].behavior).not.toBe("smooth");
  } finally {
    HTMLElement.prototype.scrollIntoView = original;
  }
});
it("invalidates a pending ascension confirmation when another tab ascends", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const c = start(0);
  c.stock.energy = 1000;
  let player = { id: "a", name: "Orion", colony: c, version: 0 };
  vi.stubGlobal("fetch", async () => Response.json(player));
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Evolution");
  press("Ascend");
  expect(screen.getByRole("dialog")).toBeTruthy();
  player = { ...player, colony: { ...start(0), ascensions: 1 }, version: 1 };
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("0 / 2,600 energy")).toBeTruthy();
});
it("distinguishes a nearly full energy bar from an affordable late ascension", async () => {
  const c = start(0);
  c.ascensions = 99;
  c.stock.energy = 7199.999 * 2 ** 99;
  serveColony(c);
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Evolution");
  expect(screen.getByText("6.33e26 energy left to reach 4.56e33")).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Ascend" }).hasAttribute("disabled"),
  ).toBe(true);
});
it("pins the resource ticker only above the viewport and disconnects on navigation", async () => {
  serveColony(start(0));
  let report: (entries: Partial<IntersectionObserverEntry>[]) => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: typeof report) {
        report = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  const { container } = render(<App />);
  await screen.findByText("Vesper Prime");
  const move = (top: number) =>
    act(() =>
      report([
        { isIntersecting: false, boundingClientRect: new DOMRect(0, top) },
      ]),
    );
  move(1000);
  expect(container.querySelector(".ticker.pinned")).toBeNull();
  move(-100);
  expect(container.querySelector(".ticker.pinned")).toBeTruthy();
  press("Edit profile");
  press("Close");
  press("Evolution");
  expect(disconnect).toHaveBeenCalled();
  press("SWARM");
  expect(screen.getByText("Vesper Prime")).toBeTruthy();
});
function delayedResponse() {
  let resolve!: (response: Response) => void;
  const delayed = new Promise<Response>((done) => {
    resolve = done;
  });
  return { delayed, resolve };
}
it("keeps the newer poll when a purchase response arrives late at the same revision", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const first = { id: "a", name: "Orion", colony: start(0), version: 0 };
  const bought = {
    ...first,
    colony: buy(first.colony, "drone", 1),
    version: 1,
  };
  const { delayed, resolve } = delayedResponse();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(first))
    .mockReturnValueOnce(delayed)
    .mockResolvedValueOnce(
      Response.json({
        ...bought,
        colony: advance(bought.colony, 5000),
        rank: 2,
      }),
    );
  vi.stubGlobal("fetch", fetch);
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Hatch 1 Drone");
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const rank = () =>
    screen.getByRole("button", { name: /Server rank/ }).textContent;
  expect(rank()).toContain("#2");
  await act(async () => resolve(Response.json({ ...bought, rank: 4 })));
  expect(rank()).toContain("#2");
  expect(screen.getByText("Hatched 1 drone")).toBeTruthy();
});
it.each(["poll", "order"])(
  "keeps the session closed after a 401 from a %s",
  async (source) => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const player = { id: "a", name: "Orion", colony: start(0), version: 0 };
    const { delayed, resolve } = delayedResponse();
    const fetch = vi.fn().mockResolvedValueOnce(Response.json(player));
    if (source === "order") fetch.mockReturnValueOnce(delayed);
    fetch
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", fetch);
    render(<App />);
    await screen.findByText("Vesper Prime");
    const wake = () => document.dispatchEvent(new Event("visibilitychange"));
    await act(async () => {
      wake();
    });
    if (source === "order") {
      await act(async () => {
        press("Hatch 1 Drone");
      });
      await act(async () => resolve(Response.json(player)));
    }
    await act(async () => {
      wake();
    });
    expect(screen.queryByText("Vesper Prime")).toBeNull();
    expect(screen.queryByText(/Reload/)).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(source === "order" ? 3 : 2);
  },
);
it("ignores an older revision delivered after a successful purchase", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const first = { id: "a", name: "Orion", colony: start(0), version: 0 };
  const { delayed, resolve } = delayedResponse();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(first))
    .mockReturnValueOnce(delayed)
    .mockResolvedValueOnce(
      Response.json({
        ...first,
        colony: buy(first.colony, "drone", 1),
        version: 1,
      }),
    );
  vi.stubGlobal("fetch", fetch);
  render(<App />);
  await screen.findByText("Vesper Prime");
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await act(async () => {
    press("Hatch 1 Drone");
  });
  await act(async () => resolve(Response.json(first)));
  expect(screen.getByText("Hatched 1 drone")).toBeTruthy();
});
it("never displays another session's rank as yours between polls", async () => {
  vi.stubGlobal("fetch", async (path: string) =>
    Response.json(backend([me, other], path)),
  );
  render(<Board id={other.id} />);
  await waitFor(() =>
    expect(screen.queryByText("Loading standings…")).toBeNull(),
  );
  expect(screen.queryByText("#1")).toBeNull();
  expect(screen.queryByText(/Reload/)).toBeTruthy();
});
it("projects production between polls and resumes syncing after a hidden tab wakes", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const colony = buy(start(0), "drone", 3);
  const fetch = vi.fn(async () =>
    Response.json({
      id: "a",
      name: "Orion",
      colony,
      version: 1,
    }),
  );
  vi.stubGlobal("fetch", fetch);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const { container } = render(<App />);
  const time = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  await time(1250);
  const biomass = () =>
    container.querySelector(".resource.meat strong")?.textContent;
  expect(biomass()).toBe("8");
  hidden.mockReturnValue(true);
  await time(5000);
  expect(biomass()).toBe("8");
  expect(fetch).toHaveBeenCalledTimes(1);
  hidden.mockReturnValue(false);
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(fetch).toHaveBeenCalledTimes(2);
});

function openDevices(linked = false) {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
    if (path === "/api/session")
      return Response.json({
        id: "a",
        name: "Orion",
        colony: start(0),
        version: 0,
        linked,
      });
    if (path === "/api/devices/code")
      return Response.json({ code: "DEAD-BEEF-C0DE" });
    if (JSON.parse(String(init.body)).code === "bad")
      return Response.json({ error: "Invalid sign-in code" }, { status: 400 });
    return Response.json({});
  });
  vi.stubGlobal("fetch", fetch);
  render(<App />);
  return fetch;
}

it("creates a private code in ranked settings and confirms revocation", async () => {
  const fetch = openDevices();
  await screen.findByText("Vesper Prime");
  press("Settings");
  press("Create code");
  const dialog = within(
    screen.getByRole("dialog", { name: "Cross-device sign-in" }),
  );
  await dialog.findByText("DEAD-BEEF-C0DE");
  expect(dialog.getByLabelText("One-time code").textContent).toBe(
    "DEAD-BEEF-C0DE",
  );
  expect(dialog.getByText(/Use once within 5 minutes/)).toBeTruthy();
  expect(dialog.getByText(/Settings → Enter code/)).toBeTruthy();
  expect(
    dialog
      .getByRole("link", { name: "Direct sign-in link" })
      .getAttribute("href"),
  ).toBe("/?signin");
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/devices/code",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ playerId: "a" }),
    }),
  );
  press("Done");
  expect(screen.queryByText("DEAD-BEEF-C0DE")).toBeNull();
  press("Sign out other devices");
  press("Cancel");
  expect(fetch).toHaveBeenCalledTimes(2);
  press("Sign out other devices");
  press("Confirm sign-out");
  await screen.findByText(/Other devices signed out/);
  expect(screen.queryByText("DEAD-BEEF-C0DE")).toBeNull();
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/devices/revoke",
    expect.anything(),
  );
});

it("replaces a code in the same dialog and keeps unfinished settings on Escape", async () => {
  const fetch = openDevices(true);
  await screen.findByText("Vesper Prime");
  press("Settings");
  fireEvent.change(screen.getByLabelText("Player name"), {
    target: { value: "Andromeda" },
  });
  press("Create code");
  const dialog = screen.getByRole("dialog", { name: "Cross-device sign-in" });
  await within(dialog).findByText("DEAD-BEEF-C0DE");
  fetch.mockResolvedValueOnce(Response.json({ code: "AAAA-BBBB-CCCC" }));
  press("New code");
  await within(dialog).findByText("AAAA-BBBB-CCCC");
  expect(screen.queryByText("DEAD-BEEF-C0DE")).toBeNull();
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(screen.queryByText("AAAA-BBBB-CCCC")).toBeNull();
  expect(screen.getByDisplayValue("Andromeda")).toBeTruthy();
  expect(screen.getByText("Sign out")).toBeTruthy();
});

it("returns from code entry to the unfinished settings without signing in", async () => {
  const fetch = openDevices();
  await screen.findByText("Vesper Prime");
  press("Settings");
  fireEvent.change(screen.getByLabelText("Player name"), {
    target: { value: "Andromeda" },
  });
  press("Enter code");
  const dialog = within(
    screen.getByRole("dialog", { name: "Cross-device sign-in" }),
  );
  const input = dialog.getByLabelText("One-time code");
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "ABCD" } });
  press("Cancel");
  expect(screen.queryByLabelText("One-time code")).toBeNull();
  expect(screen.getByDisplayValue("Andromeda")).toBeTruthy();
  press("Enter code");
  expect(screen.getByDisplayValue("")).toBe(
    screen.getByLabelText("One-time code"),
  );
  const entry = () =>
    screen.getByRole("dialog", { name: "Cross-device sign-in" });
  fireEvent(entry(), new Event("cancel", { cancelable: true }));
  expect(screen.queryByLabelText("One-time code")).toBeNull();
  press("Enter code");
  fireEvent.click(entry());
  expect(screen.getByDisplayValue("Andromeda")).toBeTruthy();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("keeps the device dialog open while the server checks a code", async () => {
  const fetch = openDevices();
  await screen.findByText("Vesper Prime");
  press("Settings");
  press("Enter code");
  const { delayed, resolve } = delayedResponse();
  fetch.mockReturnValueOnce(delayed);
  const field = screen.getByLabelText("One-time code");
  fireEvent.change(field, { target: { value: "ABCD" } });
  press("Sign in");
  const dialog = screen.getByRole("dialog", { name: "Cross-device sign-in" });
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(field.hasAttribute("readonly")).toBe(true);
  expect(
    screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled"),
  ).toBe(true);
  await act(async () => resolve(new Response(null, { status: 429 })));
  expect(within(dialog).getByRole("alert").textContent).toContain(
    "Too many requests",
  );
  expect(field.getAttribute("aria-invalid")).toBe("false");
  press("Cancel");
  expect(screen.getByText("Enter code")).toBeTruthy();
});

it("keeps the colony on a bad code and reconnects only after successful sign-in", async () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  const fetch = openDevices();
  await screen.findByText("Vesper Prime");
  press("Settings");
  press("Enter code");
  const input = screen.getByLabelText("One-time code");
  expect(input.getAttribute("spellcheck")).toBe("false");
  fireEvent.change(input, { target: { value: "bad" } });
  press("Sign in");
  expect((await screen.findByRole("alert")).textContent).toContain(
    "invalid or expired",
  );
  expect(reload).not.toHaveBeenCalled();
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(input.getAttribute("aria-describedby")).toContain(
    screen.getByRole("alert").id,
  );
  fireEvent.change(input, { target: { value: "DEAD-BEEF-C0DE" } });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(input.getAttribute("aria-invalid")).not.toBe("true");
  press("Sign in");
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/devices/signin",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ playerId: "a", code: "DEAD-BEEF-C0DE" }),
    }),
  );
});

it("offers sign-out instead of switching colonies on a linked device", async () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  const fetch = openDevices(true);
  await screen.findByText("Vesper Prime");
  press("Settings");
  expect(screen.queryByText("Enter code")).toBeNull();
  expect(screen.queryByText("Sign out other devices")).toBeNull();
  press("Sign out");
  press("Confirm sign-out");
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/devices/signout",
    expect.anything(),
  );
});

it("keeps a failed device sign-out in Settings outside the code dialog", async () => {
  const fetch = openDevices(true);
  await screen.findByText("Vesper Prime");
  press("Settings");
  press("Sign out");
  fetch.mockRejectedValueOnce(new Error("offline"));
  press("Confirm sign-out");
  const settings = within(
    screen.getByRole("dialog", { name: "Colony settings" }),
  );
  expect((await settings.findByRole("alert")).textContent).toContain(
    "Connection interrupted",
  );
  press("Cancel");
  expect(settings.queryByRole("alert")).toBeNull();
});

it("keeps device settings usable after a failed connection", async () => {
  const fetch = openDevices();
  await screen.findByText("Vesper Prime");
  press("Settings");
  fetch.mockRejectedValueOnce(new Error("offline"));
  press("Create code");
  const dialog = within(
    screen.getByRole("dialog", { name: "Cross-device sign-in" }),
  );
  expect((await dialog.findByRole("alert")).textContent).toContain(
    "Connection interrupted",
  );
  press("New code");
  await dialog.findByText("DEAD-BEEF-C0DE");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("disables device requests while waiting and hides the code after five minutes", async () => {
  const fetch = openDevices();
  await screen.findByText("Vesper Prime");
  press("Settings");
  const { delayed, resolve } = delayedResponse();
  fetch.mockReturnValueOnce(delayed);
  vi.useFakeTimers();
  press("Create code");
  expect(screen.getByText("Creating…")).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "New code" }).hasAttribute("disabled"),
  ).toBe(true);
  expect(
    screen.getByRole("button", { name: "Enter code" }).hasAttribute("disabled"),
  ).toBe(true);
  await act(async () => resolve(Response.json({ code: "DEAD-BEEF-C0DE" })));
  expect(screen.getByText("DEAD-BEEF-C0DE")).toBeTruthy();
  act(() => vi.advanceTimersByTime(300000));
  expect(screen.queryByText("DEAD-BEEF-C0DE")).toBeNull();
  expect(screen.getByText("Code expired")).toBeTruthy();
  press("Done");
  expect(screen.queryByText("Code expired")).toBeNull();
});

it("offers code entry without registration when a network hits the signup limit", async () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const fetch = vi.fn(async (path: string) =>
    path === "/api/session"
      ? Response.json({ error: "limited" }, { status: 429 })
      : Response.json({}),
  );
  vi.stubGlobal("fetch", fetch);
  render(<App />);
  await screen.findByText(/Too many new colonies/);
  press("Enter code");
  expect(screen.queryByText(/return to this colony/)).toBeNull();
  fireEvent.change(screen.getByLabelText("One-time code"), {
    target: { value: "1234-5678-90AB" },
  });
  press("Sign in");
  await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenLastCalledWith(
    "/api/devices/signin",
    expect.objectContaining({
      body: JSON.stringify({ playerId: null, code: "1234-5678-90AB" }),
    }),
  );
});

it.each([{}, { id: 2 }])(
  "clears a used or replaced code on refresh %j",
  async (status) => {
    const fetch = openDevices();
    await screen.findByText("Vesper Prime");
    press("Settings");
    fetch.mockResolvedValueOnce(
      Response.json({ code: "1111-2222-3333", id: 1 }),
    );
    press("Create code");
    await screen.findByText("1111-2222-3333");
    fetch.mockImplementation(async (path: string) =>
      Response.json(
        path === "/api/devices/status"
          ? status
          : { id: "a", name: "Orion", colony: start(0), version: 0 },
      ),
    );
    await act(async () => {
      fireEvent(document, new Event("visibilitychange"));
    });
    expect(screen.queryByText("1111-2222-3333")).toBeNull();
    expect(screen.getByText("Code no longer active")).toBeTruthy();
  },
);

it("follows remote names, preserves drafts on purchases and flags competing edits", async () => {
  const fetch = openDevices();
  await screen.findByText("Vesper Prime");
  press("Settings");
  const field = () => screen.getByLabelText("Player name") as HTMLInputElement;
  async function change(name: string, version: number) {
    fetch.mockResolvedValueOnce(
      Response.json({ id: "a", name, colony: start(0), version }),
    );
    await act(async () => {
      fireEvent(document, new Event("visibilitychange"));
    });
  }
  await change("Vega", 1);
  expect(field().value).toBe("Vega");
  fireEvent.change(field(), { target: { value: "" } });
  expect(field().value).toBe("");
  fireEvent.change(field(), { target: { value: "Draft" } });
  await change("Vega", 2);
  expect(field().value).toBe("Draft");
  await change("Lyra", 3);
  expect(field().value).toBe("Draft");
  expect(screen.getByRole("alert").textContent).toContain("Lyra");
  expect(
    screen.getByRole("button", { name: "Save name" }).hasAttribute("disabled"),
  ).toBe(true);
  press("Use current name");
  expect(field().value).toBe("Lyra");
  fireEvent.change(field(), { target: { value: "Orion" } });
  await change("Orion", 4);
  expect(screen.queryByRole("alert")).toBeNull();
  await change("Vega", 5);
  expect(field().value).toBe("Vega");
});

it("keeps a new code through a delayed check of its predecessor", async () => {
  const fetch = openDevices();
  await screen.findByText("Vesper Prime");
  press("Settings");
  fetch.mockResolvedValueOnce(Response.json({ code: "1111-2222-3333", id: 1 }));
  press("Create code");
  await screen.findByText("1111-2222-3333");
  const { delayed, resolve } = delayedResponse();
  fetch.mockImplementation(async (path: string) =>
    path === "/api/devices/status"
      ? delayed
      : Response.json({ id: "a", name: "Orion", colony: start(0), version: 0 }),
  );
  await act(async () => {
    fireEvent(document, new Event("visibilitychange"));
  });
  fetch.mockResolvedValueOnce(Response.json({ code: "2222-3333-4444", id: 2 }));
  press("New code");
  await screen.findByText("2222-3333-4444");
  await act(async () => resolve(Response.json({})));
  expect(screen.getByText("2222-3333-4444")).toBeTruthy();
});

it("forecasts accelerating production and labels full populations", () => {
  const queen = buy(
    buy(advance(buy(start(0), "drone", 3), 600000), "drone", 97),
    "queen",
    1,
  );
  const c = advance(queen, 600250);
  const exact = advance(queen, 610000);
  expect(eta(queen, { meat: exact.stock.meat })).toEqual({ seconds: 10 });
  const view = render(<Workshop c={c} act={() => {}} busy={false} />);
  expect(document.querySelector("#swarmling .eta")?.textContent).toBe(
    "Ready in ~27s",
  );
  expect(document.querySelector("#nest .eta")?.textContent).toContain("999");
  c.stock.drone = 1e200;
  view.rerender(<Workshop c={c} act={() => {}} busy={false} />);
  press("Max");
  expect(document.querySelector("#drone button.primary")?.textContent).toBe(
    "Population limit",
  );
  expect(document.querySelector("#drone .cost")).toBeNull();
});
it("serializes first registration across tabs through a browser lock", async () => {
  const lock = vi.fn(async (_key: string, run: () => Promise<unknown>) =>
    run(),
  );
  vi.stubGlobal("navigator", { locks: { request: lock } });
  openDevices();
  await screen.findByText("Vesper Prime");
  expect(lock).toHaveBeenCalledOnce();
});

it("shows nearby rivals, the next higher score and yesterday's movement", async () => {
  const row = (
    id: string,
    name: string,
    rank: number,
    harvest: number,
    change: number,
  ) => ({ ...stats(me), id, name, rank, harvest, change });
  const you = row("a", "Orion", 68, 100, 3),
    next = row("b", "Vega", 67, 140, -2),
    leader = row("c", "Lyra", 1, 5000, 0);
  vi.stubGlobal("fetch", async () =>
    Response.json({
      metric: "harvest",
      rows: [leader, row("d", "Atlas", 2, 4000, 98547)],
      leader,
      next,
      nearby: [next, you],
      you,
      total: 100000,
    }),
  );
  render(<Board id="a" />);
  await screen.findByText("#68");
  expect(screen.getByText("+98547")).toBeTruthy();
  expect(
    screen.getByText("Gap to next rank").parentElement?.textContent,
  ).toContain("40");
  expect(screen.getByText("24h change").parentElement?.textContent).toContain(
    "+3",
  );
  press("Around me");
  expect(screen.queryByText("Lyra")).toBeNull();
  expect(screen.getByText("Vega")).toBeTruthy();
  expect(screen.getByText("−2")).toBeTruthy();
  press("Leaders");
  expect(screen.getByText("Lyra")).toBeTruthy();
});
it("explains how to join an empty leaderboard", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ metric: "harvest", rows: [], total: 0 }),
  );
  render(<Board id="a" />);
  await screen.findByText(/Hatch your first drone/);
  expect(screen.queryByText(/No players match/)).toBeNull();
});
it("shows personal records and recognizes crossing the previous lifetime limit", async () => {
  const fetch = openDevices();
  await screen.findByText("Vesper Prime");
  const colony = start(0);
  colony.harvest = 1e205;
  colony.records = {
    started: 0,
    runStart: 1000,
    fastest: 62000,
    peak: 420,
    hatched: 900,
    highest: 2,
    territory: 500,
  };
  fetch.mockResolvedValueOnce(
    Response.json({ id: "a", name: "Orion", version: 1, colony }),
  );
  await act(async () => {
    fireEvent(document, new Event("visibilitychange"));
  });
  press("Stats");
  await screen.findByText("Personal statistics");
  for (const value of [
    "420/s",
    "1m 2s",
    "900",
    "500",
    "Tier 2 · Queen",
    "Colony age",
    "1e200 milestone",
  ])
    expect(screen.getByText(value)).toBeTruthy();
});

it("opens the direct sign-in link on a fresh device without registering a guest", async () => {
  const replace = vi.fn();
  vi.stubGlobal("location", { search: "?signin", replace });
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const fetch = vi.fn(async () => new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", fetch);
  render(<App />);
  await screen.findByText("Enter code");
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith(
    "/api/session",
    expect.objectContaining({ method: "GET" }),
  );
  press("Enter code");
  expect(screen.getByLabelText("One-time code")).toBeTruthy();
  press("Cancel");
  press("Start a new colony");
  expect(replace).toHaveBeenCalledWith("/");
});
it("forecasts spendable biomass when project funding ends", () => {
  const c = buy(start(0), "drone", 1);
  c.harvest = 1e200;
  c.stock.drone = 1e150;
  c.projects = { active: "hive", elapsed: { hive: 1796000 } };
  expect(eta(c, { meat: 9e150 })).toEqual({ seconds: 10 });
});

it("keeps earlier hatch goals after spending a worker tier until ascension", () => {
  const c = buy(
    buy(advance(buy(start(0), "drone", 3), 600000), "drone", 97),
    "queen",
    1,
  );
  const view = render(<Workshop c={c} act={() => {}} busy={false} />);
  const goals = () => document.querySelector(".goals")!.textContent;
  expect(goals()).not.toContain("Grow your swarm");
  c.stock.queen = 1000;
  c.stock.meat = 1e10;
  const nest = buy(c, "nest", 1);
  view.rerender(<Workshop c={nest} act={() => {}} busy={false} />);
  expect(goals()).not.toContain("Automate drone growth");
  nest.stock.energy = 1000;
  view.rerender(<Workshop c={ascend(nest)} act={() => {}} busy={false} />);
  expect(goals()).toContain("Grow your swarm");
});
it("awards the medal only to the colony whose raw harvest reached the threshold", async () => {
  vi.stubGlobal("fetch", async (path: string) =>
    Response.json(
      backend(
        [
          { ...me, harvest: 9.99999999999999e199 },
          { ...other, harvest: 1e200 },
        ],
        path,
      ),
    ),
  );
  render(<Board id="a" />);
  await screen.findByText("Lyra");
  expect(
    within(screen.getByRole("row", { name: /Orion/ })).queryByTitle(
      "1e200 milestone",
    ),
  ).toBeNull();
  expect(
    within(screen.getByRole("row", { name: /Lyra/ })).getByTitle(
      "1e200 milestone",
    ),
  ).toBeTruthy();
});

it("explains how to restart biomass production without changing a saved bulk order", () => {
  const c = start(0);
  c.stock.energy = 1000;
  const next = ascend(c);
  localStorage.setItem("hatchQuantity", "10");
  const view = render(<Workshop c={next} act={vi.fn()} busy={false} />);
  const hint = "Select ×1 or Max to hatch your first drones.";
  expect(screen.getByText(hint)).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "×10", pressed: true }),
  ).toBeTruthy();
  press("×1");
  expect(screen.queryByText(hint)).toBeNull();
  press("×10");
  expect(screen.getByText(hint)).toBeTruthy();
  view.rerender(
    <Workshop c={buy(next, "drone", 1)} act={vi.fn()} busy={false} />,
  );
  expect(screen.queryByText(hint)).toBeNull();
});
it("stops recommending ascension once the last bonus is earned", () => {
  const c = start(0);
  Object.assign(c.stock, {
    nest: 1,
    swarmling: 1,
    hatchery: 1,
    metabolism: 1,
    nexus: 1,
    expansion: 1,
    synapse: 1,
  });
  c.ascensions = 99;
  const view = render(<Workshop c={c} act={vi.fn()} busy={false} />);
  expect(screen.getByText(/Explore ascension/)).toBeTruthy();
  view.rerender(
    <Workshop c={{ ...c, ascensions: 100 }} act={vi.fn()} busy={false} />,
  );
  expect(screen.getByText("All colony goals complete.")).toBeTruthy();
  expect(screen.queryByText(/Explore ascension/)).toBeNull();
});

it("shows the next Nexus gain until the structure limit, then the combined rate", () => {
  const c = start(0);
  c.ascensions = 1;
  c.stock.nexus = 1;
  const workshop = () => <Workshop c={c} act={vi.fn()} busy={false} />;
  const view = render(workshop());
  press("Structures");
  const row = () =>
    screen.getByRole("heading", { name: /^Nexus / }).parentElement!.textContent;
  expect(row()).toContain("Next Nexus adds 0.42 energy/s");
  c.stock.nexus = 99;
  view.rerender(workshop());
  expect(row()).toContain("Next Nexus adds 0.00079 energy/s");
  c.stock.nexus = 100;
  view.rerender(workshop());
  expect(row()).toContain("Total output 2.71 energy/s");
});
