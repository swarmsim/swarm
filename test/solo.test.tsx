// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { App } from "../src/App.tsx";
import { exportSave, saveKey } from "../game/local.ts";
import { start } from "../game/model.ts";
import { setLanguage } from "../src/i18n.ts";

vi.mock("../src/edition.ts", () => ({ solo: true }));
const network = vi.fn();
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("fetch", network);
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  setLanguage("en");
  expect(network).not.toHaveBeenCalled();
});
it("plays solo across reloads without any server or leaderboard", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const view = render(<App />);
  await screen.findByText("Vesper Prime");
  expect(screen.queryByText("Leaderboard")).toBeNull();
  expect(screen.queryByText("Server rank")).toBeNull();
  expect(screen.getByText("Saved in this browser")).toBeTruthy();
  press("Max");
  press("Hatch 3 Drones");
  await screen.findByText("Hatched 3 drones");
  press("Settings");
  expect(screen.getByText(/Clearing site data/)).toBeTruthy();
  expect(screen.queryByText("Cross-device sign-in")).toBeNull();
  fireEvent.change(screen.getByLabelText("Player name"), {
    target: { value: "Vega" },
  });
  press("Save name");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  view.unmount();
  vi.mocked(Date.now).mockReturnValue(11000);
  setLanguage("de");
  const { container } = render(<App />);
  await screen.findByText("Vega");
  expect(
    screen.getByRole("button", { name: "Max", pressed: true }),
  ).toBeTruthy();
  expect(screen.getByText("In diesem Browser gespeichert")).toBeTruthy();
  expect(container.querySelector(".resource.meat strong")?.textContent).toBe(
    "35",
  );
  expect(screen.getByText("Gesamtbiomasse")).toBeTruthy();
  press("Evolution");
  expect(screen.getByText("Gründe eine neue Kolonie")).toBeTruthy();
});
it("preserves a broken save and explains why play cannot start", async () => {
  localStorage.setItem(saveKey, "broken");
  render(<App />);
  await screen.findByText(/could not be read/);
  expect(localStorage.getItem(saveKey)).toBe("broken");
});
it("warns when browser storage is blocked", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });
  render(<App />);
  await screen.findByText(/Enable browser storage/);
  expect(screen.queryByText("Saved in this browser")).toBeNull();
});
it("reports a failed save until a retry succeeds and applies the order only once", async () => {
  render(<App />);
  await screen.findByText("Vesper Prime");
  expect(screen.getByText("Saved in this browser")).toBeTruthy();
  press("Hatch 1 Drone");
  await screen.findByRole("heading", { name: "Drone 1" });
  const saved = localStorage.getItem(saveKey);
  const write = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
  press("Hatch 1 Drone");
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Could not save");
  expect(screen.queryByText("Saved in this browser")).toBeNull();
  expect(screen.getByRole("heading", { name: "Drone 1" })).toBeTruthy();
  expect(localStorage.getItem(saveKey)).toBe(saved);
  fireEvent.click(alert);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("Save failed")).toBeTruthy();
  write.mockRestore();
  press("Hatch 1 Drone");
  await screen.findByRole("heading", { name: "Drone 2" });
  expect(screen.getByText("Saved in this browser")).toBeTruthy();
  expect(screen.queryByText("Save failed")).toBeNull();
});
it("updates the colony on a save in another tab and rejects a stale purchase", async () => {
  render(<App />);
  await screen.findByText("Vesper Prime");
  const original = JSON.parse(localStorage.getItem(saveKey)!);
  const updated = { ...original, version: 1, name: "Polaris" };
  localStorage.setItem(saveKey, JSON.stringify(updated));
  press("Hatch 1 Drone");
  await screen.findByText("Polaris");
  expect(screen.getByRole("alert").textContent).toContain("another tab");
  expect(localStorage.getItem(saveKey)).toBe(JSON.stringify(updated));
  localStorage.setItem(
    saveKey,
    JSON.stringify({ ...updated, name: "Vega", version: 2 }),
  );
  fireEvent(window, new StorageEvent("storage", { key: saveKey }));
  await screen.findByText("Vega");
  localStorage.clear();
  fireEvent(window, new StorageEvent("storage", { key: null }));
  await screen.findByText("Nova");
});
it("keeps local preferences separate from other sites on the same Pages domain", async () => {
  localStorage.setItem("guide", JSON.stringify({ off: true, done: [] }));
  render(<App />);
  await screen.findByText("Vesper Prime");
  expect(screen.queryByRole("note")).toBeTruthy();
  press("Settings");
  fireEvent.click(screen.getByLabelText("Beginner hints"));
  expect(localStorage.getItem("guide")).toBe(
    JSON.stringify({ off: true, done: [] }),
  );
  expect(screen.queryByRole("note")).toBeNull();
});
it("shows local production and keeps a name validation error in the dialog", async () => {
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Max");
  press("Hatch 3 Drones");
  await screen.findByText("Hatched 3 drones");
  await waitFor(() =>
    expect(
      document.querySelector(".resource.meat strong")?.textContent,
    ).not.toBe("5"),
  );
  press("Settings");
  fireEvent.change(screen.getByLabelText("Player name"), {
    target: { value: "!!!" },
  });
  press("Save name");
  expect((await screen.findByRole("alert")).textContent).toContain("letters");
  expect(screen.getByRole("dialog")).toBeTruthy();
});
it("waits for the local save lock before confirming a purchase", async () => {
  render(<App />);
  await screen.findByText("Vesper Prime");
  let release!: () => void;
  const waiting = new Promise<void>((done) => {
    release = done;
  });
  const request = vi.fn(async (_key: string, task: () => unknown) => {
    await waiting;
    return task();
  });
  vi.stubGlobal("navigator", { locks: { request } });
  press("Hatch 1 Drone");
  expect(screen.queryByText("Saving…")).toBeTruthy();
  expect(screen.queryByText("Hatched 1 drone")).toBeNull();
  release();
  await screen.findByText("Hatched 1 drone");
  expect(screen.getByText("Saved in this browser")).toBeTruthy();
});
it("distinguishes browser failures from a damaged save", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw Error("storage denied");
  });
  render(<App />);
  await screen.findByText(/Enable browser storage/);
});
function chooseFile(contents: string) {
  const file = new File([contents], "swarm.json", { type: "application/json" });
  fireEvent.change(screen.getByLabelText("Save file"), {
    target: { files: [file] },
  });
}
it("downloads a backup and previews it before replacing a different local colony", async () => {
  let download = "";
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    expect(this.download).toMatch(
      /^swarm-Vega-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json$/,
    );
    download = decodeURIComponent(this.href.split(",")[1]);
  });
  const first = render(<App />);
  await screen.findByText("Vesper Prime");
  press("Hatch 1 Drone");
  await screen.findByText("Hatched 1 drone");
  press("Settings");
  fireEvent.change(screen.getByLabelText("Player name"), {
    target: { value: "Vega" },
  });
  press("Save name");
  await screen.findByText("Vega");
  press("Settings");
  press("Export save");
  first.unmount();
  localStorage.clear();
  const second = render(<App />);
  await screen.findByText("Vesper Prime");
  press("Settings");
  const original = localStorage.getItem(saveKey);
  chooseFile(download);
  expect(screen.getByText("Import save").hasAttribute("disabled")).toBe(true);
  await screen.findByText(/Vega/);
  expect(localStorage.getItem(saveKey)).toBe(original);
  press("Cancel");
  expect(screen.queryByText("Replace save")).toBeNull();
  expect(localStorage.getItem(saveKey)).toBe(original);
  chooseFile(download);
  await screen.findByText("Replace save");
  press("Replace save");
  await screen.findByText("Hatched 1 drone");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("Vega")).toBeTruthy();
  second.unmount();
  render(<App />);
  await screen.findByText("Hatched 1 drone");
  expect(screen.getByText("Vega")).toBeTruthy();
});
it("keeps the original save after invalid and oversized files", async () => {
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Settings");
  const original = localStorage.getItem(saveKey);
  press("Import save");
  fireEvent.change(screen.getByLabelText("Save file"), {
    target: { files: [] },
  });
  expect(screen.queryByRole("alert")).toBeNull();
  const valid = exportSave(JSON.parse(original!), Date.now());
  for (const raw of ["{}", valid.padEnd(65537)]) {
    chooseFile(raw);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "valid Swarm",
    );
    expect(screen.queryByText("Replace save")).toBeNull();
    expect(localStorage.getItem(saveKey)).toBe(original);
  }
  fireEvent.change(screen.getByLabelText("Language"), {
    target: { value: "de" },
  });
  expect(
    screen.getByRole("button", { name: "Spielstand exportieren" }),
  ).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("Spielstand");
});
it("retains a backup preview on write failure and discards it when another tab saves", async () => {
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Settings");
  const original = localStorage.getItem(saveKey)!;
  const player = JSON.parse(original);
  chooseFile(
    exportSave({ ...player, name: "Orion" }, Date.now()).padEnd(65536),
  );
  await screen.findByText("Orion");
  const write = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
  press("Replace save");
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Could not save",
  );
  expect(localStorage.getItem(saveKey)).toBe(original);
  expect(screen.getByText("Replace save")).toBeTruthy();
  write.mockRestore();
  localStorage.setItem(saveKey, JSON.stringify({ ...player, version: 1 }));
  fireEvent(window, new StorageEvent("storage", { key: saveKey }));
  await screen.findByText("Import save");
  expect(screen.queryByText("Replace save")).toBeNull();
});
it("requires confirmation to reset, preserves preferences and returns to a new colony", async () => {
  const view = render(<App />);
  await screen.findByText("Vesper Prime");
  press("Hatch 1 Drone");
  await screen.findByText("Hatched 1 drone");
  press("Evolution");
  press("Settings");
  fireEvent.click(screen.getByLabelText("Beginner hints"));
  const original = localStorage.getItem(saveKey);
  expect(screen.queryByText("Delete and restart")).toBeNull();
  press("Reset save");
  expect(screen.getByText(/permanently delete/i).textContent).toContain("Nova");
  expect(document.activeElement).toBe(screen.getByText("Cancel"));
  expect(localStorage.getItem(saveKey)).toBe(original);
  press("Cancel");
  expect(screen.queryByText("Delete and restart")).toBeNull();
  expect(localStorage.getItem(saveKey)).toBe(original);
  press("Reset save");
  press("Close");
  expect(localStorage.getItem(saveKey)).toBe(original);
  press("Settings");
  press("Reset save");
  press("Delete and restart");
  await screen.findByRole("heading", { name: "Drone 0" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Hatched 1 drone")).toBeNull();
  view.unmount();
  render(<App />);
  await screen.findByRole("heading", { name: "Drone 0" });
  press("Settings");
  expect(
    screen.getByLabelText<HTMLInputElement>("Beginner hints").checked,
  ).toBe(false);
});
it("withdraws a pending reset if another tab updates the save", async () => {
  setLanguage("de");
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Einstellungen");
  press("Spielstand zurücksetzen");
  expect(screen.getByText("Löschen und neu starten")).toBeTruthy();
  const updated = JSON.stringify({
    ...JSON.parse(localStorage.getItem(saveKey)!),
    version: 1,
  });
  localStorage.setItem(saveKey, updated);
  fireEvent(window, new StorageEvent("storage", { key: saveKey }));
  await screen.findByText("Spielstand zurücksetzen");
  expect(screen.queryByText("Löschen und neu starten")).toBeNull();
  expect(localStorage.getItem(saveKey)).toBe(updated);
});
it("keeps the existing game and settings open if reset fails", async () => {
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Settings");
  const original = localStorage.getItem(saveKey);
  press("Reset save");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  press("Delete and restart");
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Could not save",
  );
  expect(localStorage.getItem(saveKey)).toBe(original);
  expect(screen.getByText("Cancel")).toBeTruthy();
});

function recoveryFile(at = Date.now()) {
  return exportSave(
    { id: "old", version: 0, name: "Vega", colony: start(at) },
    at,
  );
}

it("downloads the damaged data and restores a valid backup only after confirmation", async () => {
  const raw = "broken { & +";
  localStorage.setItem(saveKey, raw);
  let downloaded = "";
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloaded = decodeURIComponent(this.href.split(",")[1]);
  });
  const view = render(<App />);
  await screen.findByText(/could not be read/);
  press("Download original data");
  expect(downloaded).toBe(raw);
  chooseFile(recoveryFile());
  await screen.findByText("Vega");
  press("Cancel");
  expect(localStorage.getItem(saveKey)).toBe(raw);
  chooseFile(recoveryFile());
  await screen.findByText("Replace save");
  press("Replace save");
  await screen.findByText("Vesper Prime");
  view.unmount();
  render(<App />);
  await screen.findByText("Vega");
});

it("allows a confirmed reset of unreadable data and preserves it on failure", async () => {
  localStorage.setItem(saveKey, "");
  render(<App />);
  await screen.findByText(/could not be read/);
  press("Reset save");
  press("Cancel");
  expect(localStorage.getItem(saveKey)).toBe("");
  press("Reset save");
  vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw Error("full");
  });
  press("Delete and restart");
  await screen.findByText(/Could not save your change/);
  expect(localStorage.getItem(saveKey)).toBe("");
  press("Delete and restart");
  await screen.findByText("Nova");
});

it("refuses recovery when another tab has repaired the save", async () => {
  localStorage.setItem(saveKey, "broken");
  render(<App />);
  await screen.findByText(/could not be read/);
  chooseFile(recoveryFile());
  await screen.findByText("Replace save");
  const repaired = JSON.stringify({
    name: "Lyra",
    version: 0,
    id: "new",
    colony: start(Date.now()),
  });
  localStorage.setItem(saveKey, repaired);
  press("Replace save");
  await screen.findByText("Lyra");
  expect(localStorage.getItem(saveKey)).toBe(repaired);
});

it("warns before adjusting a future backup and permits cancellation", async () => {
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Settings");
  const original = localStorage.getItem(saveKey);
  chooseFile(recoveryFile(Date.now() + 86400000));
  await screen.findByText(/ahead of this device/);
  press("Cancel");
  expect(localStorage.getItem(saveKey)).toBe(original);
});

it("offers to resume an existing save after a clock rollback without editing it on load", async () => {
  const raw = JSON.stringify({
    name: "Vega",
    version: 1,
    id: "future",
    colony: start(Date.now() + 86400000),
  });
  localStorage.setItem(saveKey, raw);
  render(<App />);
  await screen.findByText("Vega");
  expect(localStorage.getItem(saveKey)).toBe(raw);
  expect(screen.getByText(/This save is ahead of your clock/)).toBeTruthy();
  expect(screen.getByText("Saved in this browser")).toBeTruthy();
  press("Adjust time");
  await waitFor(() => expect(screen.queryByText("Adjust time")).toBeNull());
  expect(
    JSON.parse(localStorage.getItem(saveKey)!).colony.at,
  ).toBeLessThanOrEqual(Date.now());
});

it("keeps live production through a clock correction and reload", async () => {
  const time = vi.spyOn(Date, "now").mockReturnValue(10000000);
  const view = render(<App />);
  await screen.findByText("Vesper Prime");
  press("Hatch 1 Drone");
  await screen.findByText("Hatched 1 drone");
  time.mockReturnValue(13600000);
  fireEvent(document, new Event("visibilitychange"));
  const balance = () =>
    document.querySelector(".resource.meat strong")?.textContent;
  await waitFor(() => expect(balance()).toBe("3,625"));
  time.mockReturnValue(11800000);
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByText("Adjust time");
  expect(balance()).toBe("3,625");
  let backup = "";
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    backup = decodeURIComponent(this.href.split(",")[1]);
  });
  press("Settings");
  press("Export save");
  expect(JSON.parse(backup).colony.harvest).toBe(3600);
  press("Close");
  press("Adjust time");
  await waitFor(() => expect(screen.queryByText("Adjust time")).toBeNull());
  view.unmount();
  render(<App />);
  await screen.findByText("Vesper Prime");
  expect(balance()).toBe("3,625");
});
it("tracks solo statistics without a network or a ranked board", async () => {
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Hatch 1 Drone");
  await screen.findByText("Hatched 1 drone");
  press("Stats");
  await screen.findByText("Tier 1 · Drone");
  expect(screen.getByText("1/s")).toBeTruthy();
  expect(screen.queryByText("Leaderboard")).toBeNull();
});

it("retains shown production after a reload before Adjust time and lets the clock catch up", async () => {
  const time = vi.spyOn(Date, "now").mockReturnValue(10000000);
  const first = render(<App />);
  await screen.findByText("Vesper Prime");
  press("Hatch 1 Drone");
  await screen.findByText("Hatched 1 drone");
  time.mockReturnValue(13600000);
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByText("3,625", { selector: ".resource.meat strong" });
  time.mockReturnValue(11800000);
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByText("Adjust time");
  first.unmount();
  render(<App />);
  await screen.findByText("Vesper Prime");
  expect(document.querySelector(".resource.meat strong")?.textContent).toBe(
    "3,625",
  );
  expect(screen.getByText("Adjust time")).toBeTruthy();
  time.mockReturnValue(13601000);
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByText("3,626", { selector: ".resource.meat strong" });
  expect(screen.queryByText("Adjust time")).toBeNull();
});

it("warns when a clock checkpoint cannot be saved and preserves the visible balance", async () => {
  const time = vi.spyOn(Date, "now").mockReturnValue(10000000);
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Hatch 1 Drone");
  await screen.findByText("Hatched 1 drone");
  time.mockReturnValue(13600000);
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByText("3,625", { selector: ".resource.meat strong" });
  const write = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw Error("disk full");
    });
  time.mockReturnValue(11800000);
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByText(/Keep this tab open/);
  expect(screen.getByText("Save failed")).toBeTruthy();
  expect(screen.queryByText("Saved in this browser")).toBeNull();
  expect(document.querySelector(".resource.meat strong")?.textContent).toBe(
    "3,625",
  );
  write.mockRestore();
  press("Adjust time");
  await waitFor(() => expect(screen.queryByText("Adjust time")).toBeNull());
  expect(JSON.parse(localStorage.getItem(saveKey)!).colony.harvest).toBe(3600);
  expect(screen.getByText("Saved in this browser")).toBeTruthy();
});

it("tracks the rising energy target across offline production, ascension and reload", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(625_000);
  const c = start(0);
  c.ascensions = 1;
  c.stock.nexus = 4;
  localStorage.setItem(
    saveKey,
    JSON.stringify({ name: "Vega", version: 1, id: "rise", colony: c }),
  );
  const view = render(<App />);
  await screen.findByText("Vesper Prime");
  press("Evolution");
  const bar = screen.getByRole("progressbar", { name: "Energy" });
  expect(
    screen.getByText(/Each additional Nexus adds less energy/),
  ).toBeTruthy();
  expect(bar.getAttribute("max")).toBe("2600");
  expect(bar.getAttribute("value")).toBe("1000");
  expect(screen.getByText("1,000 / 2,600 energy")).toBeTruthy();
  expect(screen.getByText("Ready in 00:16:40")).toBeTruthy();
  const button = screen.getByRole("button", { name: "Ascend" });
  expect(button.hasAttribute("disabled")).toBe(true);
  clock.mockReturnValue(1_525_000);
  fireEvent(document, new Event("visibilitychange"));
  expect(button.hasAttribute("disabled")).toBe(true);
  expect(screen.getByText("Ready in 00:01:40")).toBeTruthy();
  clock.mockReturnValue(1_625_000);
  fireEvent(document, new Event("visibilitychange"));
  expect(button.hasAttribute("disabled")).toBe(false);
  expect(screen.getByText("2,600 / 2,600 energy")).toBeTruthy();
  expect(screen.queryByText(/Ready in/)).toBeNull();
  expect(screen.getByText("Ready to ascend")).toBeTruthy();
  press("Ascend");
  const confirmation = screen.getByRole("dialog", { name: "Ascend now?" });
  expect(confirmation.textContent).toContain(
    "Your colony will reset immediately.",
  );
  expect(confirmation.textContent).toMatch(/Production bonus.*×2.*×4/);
  press("Cancel");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("2,600 / 2,600 energy")).toBeTruthy();
  press("Ascend");
  press("Reset and ascend");
  await screen.findByText("0 / 6,400 energy");
  expect(screen.queryByText("Ready to ascend")).toBeNull();
  expect(screen.queryByText(/Ready in/)).toBeNull();
  view.unmount();
  setLanguage("de");
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Evolution");
  expect(screen.getByText("0 / 6.400 Energie")).toBeTruthy();
  expect(
    screen.getByText(/Jeder weitere Nexus liefert weniger Energie/),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Aufsteigen" }).hasAttribute("disabled"),
  ).toBe(true);
});

it("shows the last fraction of energy and time before an ascension", async () => {
  vi.spyOn(Date, "now").mockReturnValue(0);
  const c = start(0);
  c.stock.nexus = 1;
  c.stock.energy = 998.25;
  localStorage.setItem(
    saveKey,
    JSON.stringify({ name: "Vega", version: 1, id: "near", colony: c }),
  );
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Evolution");
  expect(screen.getByText("Ready in 00:00:05")).toBeTruthy();
  c.ascensions = 10;
  c.stock.energy = 2_892_800 - 0.001;
  localStorage.setItem(
    saveKey,
    JSON.stringify({ name: "Vega", version: 2, id: "near", colony: c }),
  );
  fireEvent(window, new StorageEvent("storage", { key: saveKey }));
  await screen.findByText("Ready in 00:00:01");
  expect(screen.getByText("<0.01 energy left to reach 2.89M")).toBeTruthy();
});

it("replaces ascension instructions with a final multiplier at level 100", async () => {
  const c = start(Date.now());
  c.ascensions = 99;
  c.stock.energy = 7200 * 2 ** 99;
  localStorage.setItem(
    saveKey,
    JSON.stringify({ name: "Vega", version: 1, id: "end", colony: c }),
  );
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Evolution");
  press("Ascend");
  press("Reset and ascend");
  await screen.findByText("Maximum ascensions reached");
  expect(screen.getByText("Final multiplier ×1.26e30")).toBeTruthy();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.queryByText("Generate energy")).toBeNull();
  expect(screen.queryByRole("button", { name: "Ascend" })).toBeNull();
  press("Settings");
  fireEvent.change(screen.getByLabelText("Language"), {
    target: { value: "de" },
  });
  press("Schließen");
  expect(screen.getByText("Maximale Aufstiegsstufe erreicht")).toBeTruthy();
});
it("collects a first title before late-game projects unlock", async () => {
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Hatch 1 Drone");
  await screen.findByText("Hatched 1 drone");
  fireEvent.click(
    await screen.findByRole("button", { name: "Dismiss achievement" }),
  );
  await waitFor(() => expect(screen.queryByText(/Title unlocked/)).toBeNull());
  press("Projects");
  expect(screen.getByText(/Unlock projects at/)).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Start Planetary Hive" }),
  ).toBeNull();
  press("Achievements");
  press("Equip Pioneer");
  await screen.findByRole("button", { name: "Remove Pioneer" });
  press("Colony");
  expect(screen.getByText("Pioneer")).toBeTruthy();
  press("Stats");
  expect(screen.getByText("Pioneer")).toBeTruthy();
  press("Achievements");
  press("Remove Pioneer");
  await screen.findByRole("button", { name: "Equip Pioneer" });
});
it("saves funding and equips offline rewards in both languages", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  const colony = start(1000);
  colony.stock.drone = 1e150;
  colony.harvest = 1e200;
  localStorage.setItem(
    saveKey,
    JSON.stringify({ name: "Vega", id: "a", version: 0, colony }),
  );
  const view = render(<App />);
  await screen.findByText("Vesper Prime");
  press("Projects");
  press("Start Planetary Hive");
  await screen.findByRole("button", { name: "Pause Planetary Hive" });
  clock.mockReturnValue(61000);
  press("Pause Planetary Hive");
  await screen.findByRole("button", { name: "Resume Planetary Hive" });
  press("Resume Planetary Hive");
  await screen.findByRole("button", { name: "Pause Planetary Hive" });
  press("Colony");
  press("Planetary Hive");
  view.unmount();
  clock.mockReturnValue(1801000);
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Projects");
  press("Use Amber Spire");
  await screen.findByRole("button", { name: "Restore Vesper Prime" });
  press("Achievements");
  press("Equip Hive Sovereign");
  await screen.findByRole("button", { name: "Remove Hive Sovereign" });
  press("Colony");
  expect(screen.getByText("Amber Spire")).toBeTruthy();
  expect(screen.getByText("Hive Sovereign")).toBeTruthy();
  cleanup();
  setLanguage("de");
  render(<App />);
  await screen.findByText("Bernsteinspitze");
  press("Projekte");
  press("Erfolge");
  expect(screen.getByText("Stockregent")).toBeTruthy();
});
it("announces newly earned titles and opens the collection", async () => {
  render(<App />);
  await screen.findByText("Vesper Prime");
  expect(screen.queryByText(/Title unlocked/)).toBeNull();
  press("Hatch 1 Drone");
  fireEvent.click(
    await screen.findByRole("button", { name: "Title unlocked · Pioneer" }),
  );
  expect(screen.getByRole("button", { name: "Equip Pioneer" })).toBeTruthy();
  await waitFor(() => expect(screen.queryByText(/Title unlocked/)).toBeNull());
  press("Colony projects");
  expect(screen.getByText("Planetary Hive")).toBeTruthy();
});
it("can switch funding and wear the orbital emblem independently of a title", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const colony = start(1000);
  colony.harvest = 1e200;
  colony.stock.drone = 1e200;
  colony.stock.metabolism = 70;
  colony.projects = { active: "hive", elapsed: { orbit: 7200000 } };
  localStorage.setItem(
    saveKey,
    JSON.stringify({ name: "Vega", id: "a", version: 0, colony }),
  );
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Projects");
  expect(screen.getByText("In progress")).toBeTruthy();
  press("Switch to Galactic Swarm");
  await screen.findByRole("button", { name: "Pause Galactic Swarm" });
  press("Equip emblem");
  await screen.findByRole("button", { name: "Remove emblem" });
  press("Colony");
  expect(screen.getByRole("img", { name: "Orbital emblem" })).toBeTruthy();
  press("Stats");
  expect(screen.getByRole("img", { name: "Orbital emblem" })).toBeTruthy();
  press("Projects");
  press("Remove emblem");
  await screen.findByRole("button", { name: "Equip emblem" });
});
it("shows gross requirements and blocks low rates without blocking Pause", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const colony = start(1000);
  colony.stock.drone = 1e175;
  colony.harvest = 1e200;
  colony.projects = {
    active: "stellar",
    elapsed: { stellar: 10000 },
    rated: true,
  };
  localStorage.setItem(
    saveKey,
    JSON.stringify({ name: "Vega", id: "a", version: 0, colony }),
  );
  render(<App />);
  await screen.findByText("Vesper Prime");
  expect(screen.getByText(/Needs 1e200\/s/)).toBeTruthy();
  press("Projects");
  expect(screen.getByText("Gross biomass · 1e175/s")).toBeTruthy();
  expect(
    screen
      .getByRole("button", { name: "Switch to Galactic Swarm" })
      .hasAttribute("disabled"),
  ).toBe(true);
  expect(screen.getByText("Minimum · 1e220/s")).toBeTruthy();
  press("Pause Stellar Colony");
  const resume = await screen.findByRole("button", {
    name: "Resume Stellar Colony",
  });
  expect(resume.hasAttribute("disabled")).toBe(true);
  press("Start Orbital Swarm");
  await screen.findByRole("button", { name: "Pause Orbital Swarm" });
});
it("keeps every offline unlock visible until acknowledged and remembers dismissal after reload", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1800000);
  const colony = start(0);
  colony.harvest = 1e200;
  colony.stock.drone = 1e150;
  colony.stock.swarmling = 10;
  colony.projects = { active: "hive", elapsed: {}, rated: true };
  localStorage.setItem(
    saveKey,
    JSON.stringify({ name: "Vega", id: "a", version: 0, colony }),
  );
  const view = render(<App />);
  await screen.findByText("Vesper Prime");
  const notice = screen.getByRole("status");
  expect(notice.textContent).toContain("Pathfinder");
  expect(notice.textContent).toContain(
    "Planetary Hive completed · Hive Sovereign",
  );
  press("Stats");
  expect(screen.getByRole("status").textContent).toContain("Hive Sovereign");
  view.unmount();
  const again = render(<App />);
  await screen.findByText("Vesper Prime");
  press("Dismiss achievement");
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  again.unmount();
  render(<App />);
  await screen.findByText("Vesper Prime");
  expect(screen.queryByRole("status")).toBeNull();
  press("Projects");
  expect(screen.getByRole("button", { name: "Use Amber Spire" })).toBeTruthy();
});

it("spends banked evolution points, previews a trade and preserves cooldowns on reload", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(0);
  const c = start(0);
  c.ascensions = 10;
  Object.assign(c.stock, { nexus: 4, meat: 4000, territory: 10 });
  localStorage.setItem(
    saveKey,
    JSON.stringify({ name: "Vega", version: 1, id: "evolve", colony: c }),
  );
  const view = render(<App />);
  await screen.findByText("Vesper Prime");
  press("Evolution");
  expect(screen.getByText("10 points available")).toBeTruthy();
  press("Maximize Growth");
  await screen.findByText("0 points available");
  expect(
    screen
      .getByRole("button", { name: "Improve Brood" })
      .hasAttribute("disabled"),
  ).toBe(true);
  press("Refund points");
  press("Confirm refund");
  await screen.findByText("10 points available");
  press("Improve Attunement");
  await screen.findByText("9 points available");
  press("Nexus Overdrive");
  await screen.findByText("Active · 00:01:00");
  press("Biomass Conversion");
  await waitFor(() =>
    expect(JSON.parse(localStorage.getItem(saveKey)!).colony.stock.meat).toBe(
      3000,
    ),
  );
  view.unmount();
  clock.mockReturnValue(61000);
  render(<App />);
  await screen.findByText("Vesper Prime");
  expect(
    screen
      .getByRole("button", { name: "Nexus Overdrive" })
      .hasAttribute("disabled"),
  ).toBe(true);
  expect(screen.getByText("Cooldown · 00:03:59")).toBeTruthy();
  press("Evolution");
  expect(screen.getByText("9 points available")).toBeTruthy();
  expect(
    screen
      .getByRole("button", { name: "Refund points" })
      .hasAttribute("disabled"),
  ).toBe(true);
});
it("accounts for Overdrive expiring before reaching the energy target", async () => {
  vi.spyOn(Date, "now").mockReturnValue(0);
  const c = start(0);
  c.ascensions = 1;
  c.stock.nexus = 4;
  localStorage.setItem(
    saveKey,
    JSON.stringify({ name: "Vega", version: 1, id: "boost", colony: c }),
  );
  render(<App />);
  await screen.findByText("Vesper Prime");
  press("Nexus Overdrive");
  await screen.findByText("Active · 00:00:15");
  press("Evolution");
  expect(screen.getByText("Ready in 00:26:35")).toBeTruthy();
  expect(
    screen
      .getByRole("button", { name: "Biomass Conversion" })
      .hasAttribute("disabled"),
  ).toBe(true);
});
