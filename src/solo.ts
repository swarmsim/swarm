import { useEffect, useState } from "react";
import {
  DamagedSave,
  checkpoint,
  openSave,
  saveAction,
  saveKey,
  type Backup,
  type LocalAction,
} from "../game/local.ts";
import { advance } from "../game/model.ts";
import type { Player } from "../game/protocol.ts";
import { errorKey, t } from "./i18n.ts";
import type { Key } from "./locales/en.ts";

// Serialize the read, revision check and write across tabs on Pages.
async function locked<T>(operation: () => T) {
  return navigator.locks
    ? navigator.locks.request(saveKey, operation)
    : operation();
}

function useLocalPlayer() {
  const [save, setPlayer] = useState<Player | DamagedSave | "unavailable">();
  async function load() {
    try {
      setPlayer(await locked(() => openSave(localStorage, Date.now())));
    } catch (e) {
      setPlayer(e instanceof DamagedSave ? e : "unavailable");
    }
  }
  useEffect(() => {
    void load();
    function changed(event: StorageEvent) {
      if (event.key === saveKey || event.key === null) void load();
    }
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  const current = save === "unavailable" ? undefined : save;
  const problem: Key | undefined =
    save === "unavailable" ? "solo.unavailable" : undefined;
  const damaged = current instanceof DamagedSave ? current : undefined;
  const player = current instanceof DamagedSave ? undefined : current;
  return { current, player, damaged, setPlayer, load, problem };
}

function useCheckpoint(player: Player | undefined, at?: number) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!player || at === undefined) return;
    let live = true;
    void locked(() => checkpoint(localStorage, player, at)).catch(() => {
      if (live) setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [player, at]);
  return at !== undefined && failed;
}

function useProduction(player?: Player) {
  const [clock, setClock] = useState({
    player,
    at: Date.now(),
    now: Date.now(),
  });
  useEffect(() => {
    const update = () => {
      if (document.hidden) return;
      const now = Date.now();
      setClock((last) => ({
        player,
        now,
        at: last.player === player ? Math.max(now, last.at) : now,
      }));
    };
    update();
    const timer = setInterval(update, 250);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [player]);
  const colony =
    player &&
    advance(player.colony, clock.player === player ? clock.at : Date.now());
  const ahead =
    colony && colony.at > (clock.player === player ? clock.now : Date.now());
  const unsaved = useCheckpoint(player, ahead ? colony?.at : undefined);
  return { colony, ahead, unsaved };
}

function actionError(e: unknown): Key {
  if (e instanceof Error && e.message === "stale") return "error.stale";
  const key = e instanceof Error ? errorKey(e.message) : "error.invalid";
  return key === "error.invalid" ? "solo.writeError" : key;
}

export function useSolo() {
  const { current, player, damaged, setPlayer, load, problem } =
    useLocalPlayer();
  const { colony, ahead, unsaved } = useProduction(player);
  const [busy, setBusy] = useState(false);
  const [writeFailed, setWriteFailed] = useState(false);
  const [error, setError] = useState<Key>();
  const clear = () => setError(undefined);
  async function send(action: LocalAction) {
    if (!current) return false;
    const shown = player && colony ? { ...player, colony } : current;
    setBusy(true);
    clear();
    try {
      setPlayer(
        await locked(() => saveAction(localStorage, shown, action, Date.now())),
      );
      setWriteFailed(false);
      return true;
    } catch (e) {
      const key = actionError(e);
      setError(key);
      if (key === "solo.writeError") setWriteFailed(true);
      else await load();
      return false;
    } finally {
      setBusy(false);
    }
  }
  return {
    player,
    damaged,
    colony,
    send,
    restore: (backup: Backup) => send({ type: "restore", backup }),
    unsaved,
    saveFailed: writeFailed || unsaved,
    adjust: ahead ? () => send({ type: "adjust" }) : undefined,
    reset: () => send({ type: "reset" }),
    busy,
    problem,
    clear,
    rank: 0,
    offline: false,
    error: error ? t(error) : "",
  };
}
