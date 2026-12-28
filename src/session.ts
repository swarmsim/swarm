import { useEffect, useRef, useState } from "react";
import { advance } from "../game/model.ts";
import type { Action, Player, Session } from "../game/protocol.ts";
import { t, errorKey } from "./i18n.ts";
import type { Key } from "./locales/en.ts";

export const signInQuery = "?signin";

export class RequestError extends Error {
  key: Key;
  constructor(key: Key) {
    super(key);
    this.key = key;
  }
}

export async function request(path: string, body?: object) {
  const response = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new RequestError(await failure(response));
  return response.json();
}
async function failure(response: Response): Promise<Key> {
  if (response.status === 400) return errorKey((await response.json()).error);
  if (response.status === 401) return "error.session";
  if (response.status === 409) return "error.stale";
  // Only the registration limiter sends a JSON message.
  if (response.status === 429)
    return response.headers.get("content-type")?.includes("application/json")
      ? "error.signup"
      : "error.limit";
  return "error.connection";
}
export function useSession(showBoard: boolean) {
  const { rank, snapshot, load, accept, linked } = useSnapshot();
  const pending = useRef(false);
  const [problem, setProblem] = useState<Key>();
  const expired = problem === "error.session";
  // Only a reload can start another session. A pending poll must not
  // bring the previous colony back after an order reports expiration.
  function report(next?: Key) {
    setProblem((current) => (current === "error.session" ? current : next));
  }
  async function refresh() {
    if (pending.current) return;
    pending.current = true;
    try {
      await load();
      report();
    } catch (e) {
      report(e instanceof RequestError ? e.key : "loading.offline");
    } finally {
      pending.current = false;
    }
  }
  usePolling(showBoard, problem, refresh);
  const player = expired ? undefined : snapshot?.player;
  const { send, busy, error, clear } = useOrders(player, accept, (key) =>
    key === "error.session" ? report(key) : void refresh(),
  );
  const colony = snapshot && project(snapshot.player, snapshot.received);
  return {
    player,
    linked,
    rank,
    colony,
    send,
    error,
    problem,
    offline: !!problem,
    busy,
    clear,
  };
}

function usePolling(
  showBoard: boolean,
  problem: Key | undefined,
  refresh: () => Promise<void>,
) {
  const paused = problem === "error.session" || problem === "error.signup";
  const [, tick] = useState(0);
  useEffect(() => {
    if (paused) return;
    void refresh();

    const update = setInterval(() => {
      if (!document.hidden && !showBoard) tick((x) => x + 1);
    }, 250);
    const wake = () => {
      if (!document.hidden) void refresh();
    };
    const poll = setInterval(wake, 5000);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(poll);
      clearInterval(update);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [showBoard, paused]);
}
function useOrders(
  player: Player | undefined,
  accept: (p: Session) => void,
  recover: (key: Key) => void,
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Key>();
  async function send(action: Action) {
    if (!player) return false;
    setBusy(true);
    setError(undefined);
    try {
      accept(
        await request("action", {
          ...action,
          playerId: player.id,
          version: player.version,
        }),
      );
      return true;
    } catch (e) {
      const key = e instanceof RequestError ? e.key : "error.connection";
      setError(key);
      recover(key);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return {
    send,
    busy,
    error: error ? t(error) : "",
    clear: () => setError(undefined),
  };
}

function project({ colony }: Player, received: number) {
  return advance(colony, colony.at + performance.now() - received);
}

function older(player: Session, previous: Session) {
  return (
    player.version < previous.version ||
    (player.version === previous.version &&
      player.colony.at < previous.colony.at)
  );
}

async function firstSession(): Promise<Session> {
  if (location.search === signInQuery) {
    // A fresh device can redeem a code without taking a registration slot.
    const session = await request("session");
    history.replaceState(null, "", "/");
    return session;
  }
  const connect = () => request("session", {});
  // The browser applies Set-Cookie before the next waiting tab connects.
  return navigator.locks
    ? navigator.locks.request("swarm.ranked.connect", connect)
    : connect();
}

function useSnapshot() {
  const [rank, setRank] = useState(0);

  const [snapshot, setSnapshot] = useState<{
    player: Session;
    received: number;
  }>();

  const latest = useRef<Session | undefined>(undefined);
  function accept(player: Session) {
    const previous = latest.current;
    if (previous && previous.id !== player.id)
      throw new RequestError("error.session");
    if (previous && older(player, previous)) return;
    if (player.rank) setRank(player.rank);
    latest.current = player;
    setSnapshot({ player, received: performance.now() });
  }
  async function load() {
    // Only the first request can register a colony. Later polls are read-only.
    if (latest.current) return accept(await request("session"));
    accept(await firstSession());
  }
  return {
    rank,
    snapshot,
    load,
    accept,
    linked: Boolean(snapshot?.player.linked),
  };
}
