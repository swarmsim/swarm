import type { DatabaseSync } from "node:sqlite";
import type { BoardPage, BoardRow, Stats } from "../game/protocol.ts";
import { type stats, scores, byMetric, type Metric } from "../game/rank.ts";

type Score = Stats & { id: string };
type PlayerScore = ReturnType<typeof stats>;

// Keep distinct row offsets for paging and looking up the current player.
// Equal scores have one shared competition rank (1, 1, 3).
function order<T extends Score>(scores: T[], metric: Metric) {
  const rows = scores.slice().sort(byMetric(metric));
  const ranks: number[] = [];
  const index = new Map<string, number>();
  rows.forEach((row, i) => {
    index.set(row.id, i);
    ranks.push(
      i > 0 && row[metric] === rows[i - 1][metric] ? ranks[i - 1] : i + 1,
    );
  });
  return { rows, index, ranks };
}
type Order = ReturnType<typeof order<PlayerScore>>;
export type Standings = {
  at: number;
  rows: PlayerScore[];
  sorted: Partial<Record<Metric, Order>>;
};

function snapshot({
  id,
  harvest,
  size,
  rate,
  energy,
  territory,
  ascensions,
}: Score): Score {
  return { id, harvest, size, rate, energy, territory, ascensions };
}
function previousRanks(rows: Score[], metric: Metric) {
  const { rows: sorted, ranks } = order(rows.map(scores), metric);
  return new Map(sorted.map((row, i) => [row.id, ranks[i]]));
}

// Store a single public score sample per active UTC hour. Missing samples
// stay unknown, including for colonies that joined during the last day.
function history(db: DatabaseSync) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS rank_history(hour INTEGER PRIMARY KEY, scores TEXT NOT NULL)",
  );
  const insert = db.prepare("INSERT OR IGNORE INTO rank_history VALUES(?,?)");
  const find = db.prepare("SELECT scores FROM rank_history WHERE hour=?");
  const prune = db.prepare("DELETE FROM rank_history WHERE hour<?");
  let lastHour: number | undefined;
  let previous: Score[] = [];
  const cache = new Map<Metric, Map<string, number>>();
  function sample(s: Standings) {
    const hour = Math.floor(s.at / 3600000);
    if (hour === lastHour || !s.rows.length) return;
    if (!find.get(hour)) insert.run(hour, JSON.stringify(s.rows.map(snapshot)));
    prune.run(hour - 24);
    const old = find.get(hour - 24);
    previous = old ? JSON.parse(String(old.scores)) : [];
    cache.clear();
    lastHour = hour;
  }
  function yesterday(metric: Metric) {
    let ranks = cache.get(metric);
    if (!ranks) {
      ranks = previousRanks(previous, metric);
      cache.set(metric, ranks);
    }
    return ranks;
  }
  return { sample, yesterday };
}

function pageOf(
  order: Order,
  previous: Map<string, number>,
  id: string,
  metric: Metric,
  query: string,
  limit: number,
): BoardPage {
  const { rows, index, ranks } = order;
  function at(i: number): BoardRow {
    const row = rows[i],
      rank = ranks[i];
    const before = previous.get(row.id);
    return {
      ...snapshot(row),
      name: row.name,
      title: row.title,
      milestone: row.milestone,
      emblem: row.emblem,
      rank,
      change: before === undefined ? undefined : before - rank,
    };
  }
  const page: BoardRow[] = [];
  for (let i = 0; i < rows.length && page.length < limit; i++) {
    if (rows[i].name.toLowerCase().includes(query)) page.push(at(i));
  }
  const mine = index.get(id);
  const body: BoardPage = {
    metric,
    total: rows.length,
    leader: rows.length ? at(0) : undefined,
    rows: page,
  };
  if (mine !== undefined) {
    body.you = at(mine);
    if (ranks[mine] > 1) body.next = at(ranks[mine] - 2);
    body.nearby = [];
    for (
      let i = Math.max(0, mine - 2);
      i <= Math.min(mine + 2, rows.length - 1);
      i++
    )
      body.nearby.push(at(i));
  }
  return body;
}

export function leaderboard(
  db: DatabaseSync,
  standings: () => Promise<Standings>,
) {
  const { sample, yesterday } = history(db);
  async function ranked(metric: Metric) {
    const s = await standings();
    sample(s);
    return (s.sorted[metric] ??= order(s.rows, metric));
  }
  async function rankOf(id: string) {
    const { index, ranks } = await ranked("harvest");
    const i = index.get(id);
    return i === undefined ? 0 : ranks[i];
  }
  async function board(
    id: string,
    metric: Metric,
    query: string,
    limit: number,
  ) {
    return pageOf(
      await ranked(metric),
      yesterday(metric),
      id,
      metric,
      query,
      limit,
    );
  }
  return { rankOf, board };
}
