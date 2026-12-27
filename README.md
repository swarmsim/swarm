# Swarm · Vesper Prime

[Play single player](https://endogen.github.io/swarm/) or run a ranked multiplayer server with Docker. Both editions of this GPLv3 fork of [Swarm Simulator](https://github.com/swarmsim/swarm) use the same unit catalog, React interface and simulation.

![Vesper Prime](public/vesper.webp)

## Personal statistics

Open **Stats** in either edition to see lifetime biomass, peak biomass per second, fastest ascension, total units hatched, highest worker tier, colony age and lifetime territory earned. Records survive ascension. Hatch totals include automatic production, and ascension times include time away. In ranked play, only devices signed into your colony can see its personal records.

For older saves, the game replays a complete activity log to recover milestones when the replay matches the saved stock. Otherwise it counts what the remaining history and stock can prove, including workers spent on higher tiers. Stats flags incomplete history. If the start of your current run is missing, the game starts timing your next run when you ascend.

## Colony projects and achievements

Open **Projects → Achievements** or **Stats → Achievements** to see all 11 collectible titles. Hatch a drone for **Pioneer**. Existing colonies receive credit for milestones their saved records can confirm. Choose one title at a time and change it whenever you like. In ranked play your equipped title and emblem appear on the leaderboard. Project progress and your other titles stay private.

At **1e200 lifetime biomass**, projects become available. Start one at a time when your gross biomass production reaches its minimum. The active project uses 25% of new production. The colony shows the remaining spendable rate. Lifetime biomass, peak production and leaderboard rates count the full output.

| Project | Minimum biomass/s | Production time | Cosmetic reward | Title |
| --- | ---: | ---: | --- | --- |
| Planetary Hive | 1e150 | 30 min | Amber Spire appearance | Hive Sovereign |
| Orbital Swarm | 1e175 | 2 hours | Orbital emblem | Orbit Walker |
| Stellar Colony | 1e200 | 8 hours | Nacre homeworld | Starfarer |
| Galactic Swarm | 1e220 | 24 hours | Astral Crown appearance | Voice of the Galaxy |

When production drops below the minimum, the timer and contribution pause. Both resume automatically when the rate recovers, including while you are away. Funding stops at completion. You can manually pause or switch projects without losing time already invested. Ascension preserves project progress and rewards. After ascending, rebuild production to the required rate to resume the active project.

New titles and project completions stay in a private notice until you dismiss it or open the collection from it. Dismissals sync across linked devices. Equip completed rewards in **Projects** and titles in **Achievements**. Appearances and emblems are purely cosmetic. You can restore Vesper Prime at any time.

When upgrading from the original projects release, ranked servers credit earlier progress through the first updated server launch. Solo games credit earlier progress through the first load of the old save or import of an old backup.

## Single player

[Open Vesper Prime on GitHub Pages](https://endogen.github.io/swarm/). Your browser saves your purchases, ascensions, project choices, equipped rewards and name changes automatically. When you return, your colony earns production for the time you were away. Lifetime biomass appears alongside swarm size.

Use the same browser profile and URL to resume. **Clearing site data deletes your colony.** Private windows may discard saves when closed. This edition has no server rankings or cross-device sync. Your local colony and ranked saves are independent.

### Back up or move a colony

1. Open **Settings → Colony backup → Export save** to download a dated JSON file.
2. On the destination browser, export its current colony first if you want to keep it. Then open **Settings → Colony backup → Import save** and select the file.
3. Check the player name, save date, lifetime biomass and ascensions. Choose **Replace save** to restore the colony or **Cancel** to keep playing the current one.

The colony earns production for the time since export. Browser preferences stay on each device. The two copies progress independently.

If a backup is ahead of this device’s clock, the preview warns you. **Replace save** keeps the saved resources, shifts activity times by the clock difference and resumes production immediately. If your local clock moves backward while you play, the game saves the latest production it displayed. You can reload before choosing **Adjust time** or wait for the clock to catch up. If the browser cannot store that progress, keep the tab open and export a backup before reloading.

If a local save cannot be read, **Recover your colony** lets you download the original data before you import a valid backup or confirm a reset. Canceling leaves the original data in place. Recovery checks for changes from other tabs before replacing anything.

### Start over

Open **Settings → Reset save**. Check the player name in the warning. **Cancel** keeps your colony. **Delete and restart** permanently replaces the local save with a new colony named Nova, including a fresh start for lifetime biomass and ascensions. Export a backup first if you want to play the old colony again. Your browser preferences and ranked game stay intact.

## Run multiplayer locally

With Docker Compose, run the following command at the repository root.

```sh
docker compose up --build -d
```

Open [the colony](http://localhost:2015). To choose another host port, set `PORT` before starting Compose. The named volume `colonies` keeps saves across container replacements.

For local development with Node.js 24.12 or later and npm, run the following commands at the root.

```sh
npm ci
npm test
npm start
```

The start command builds the frontend and serves it with the API on [127.0.0.1:2015](http://127.0.0.1:2015). Rebuild with `npm run build` and refresh after client changes. Restart for server changes. Both editions share the root [package.json](package.json) and [lockfile](package-lock.json).

## Start a swarm

1. Hatch drones. Each costs 10 biomass and one larva. Choose ×1, ×10, 50% or Max. Max hatches as many of the selected unit as you can afford. 50% hatches half that number, rounded down, with a minimum of one if affordable. Each purchase recalculates the quantity.
2. Grow to 100 drones and save 810 biomass and one larva for a queen. The queen consumes those drones and produces two new drones per second. Higher tiers appear as their predecessors grow.
3. Hatch swarmlings for territory. Structures increase larva production and generate energy. Upgrades multiply output. Open Evolution to see how much energy you need to ascend.
4. Open Settings to set your public name, language, sound, animations and beginner hints. Short hints teach the basics during play and stop once you have learned them. The game also works with reduced motion and without WebGL.

The game is available in English and German. It follows the browser's preferred languages and falls back to English. A language chosen in Settings is saved in the browser and takes precedence. To add a language, copy [src/locales/de.ts](src/locales/de.ts), translate it and register it in [src/i18n.ts](src/i18n.ts). The type check reports missing keys.

## Evolution

The first ascension costs **1,000 energy**. Each ascension permanently doubles production, including energy. Energy targets rise faster to account for how quickly you can rebuild. The first four targets are 1,000, 2,600, 6,400 and 16,000 energy. You can ascend 100 times.

Every Nexus helps, but each adds less energy per second than the last. Before ascension bonuses, one Nexus produces 0.35 energy per second, three produce 0.7 together, and 100 produce about 1.36. **Structures** shows what the next Nexus adds. **Evolution** shows the wait at your current rate. Production continues while you’re away. Spending energy on upgrades delays ascension.

Before skills and temporary boosts, multiply both of these values by `2ⁿ` after `n` completed ascensions.

- With `k` Nexuses, base energy per second is `1.4 × k / (k + 3)`.
- The base target starts at 1,000. Each reset adds to the base target. Add 300 for each of resets 1–2, 400 for reset 3, 100 for each of 4–9, 225 for reset 10, 65 for each of 11–18, 35 for each of 19–48, then 55 per reset. The larger steps at 3 and 10 account for conversions and saved skill points.

Ascending resets resources, units, structures and upgrades. You keep your name, lifetime biomass, records, ascension bonuses, projects and rewards. Existing saves keep their energy and completed ascensions. The new target applies to the current run. Previous Nexus rates apply until the first load of an older solo save or backup, or until the ranked server switches rules.

### Active abilities

After your first ascension, open **Colony** or **Evolution** to use an ability. Both pages show the current cost, effect and remaining cooldown. Cooldowns start on activation. Boosts expire on the game clock even while offline. Ascending clears all temporary effects and cooldowns. There is no penalty for leaving abilities unused.

- **Nexus Overdrive** unlocks at ascension 1. Triple energy production for 15 seconds, gaining 5 seconds per ascension up to 60 seconds. Requires a Nexus. Cooldown of 5 minutes.
- **Biomass Conversion** unlocks at ascension 3. With at least 1,000 biomass and a Nexus, spend 25% of current biomass to receive 15 seconds of normal energy production. Cooldown of 3 minutes.
- **Territorial Harvest** unlocks at ascension 3. With at least 1 territory and a Nexus, spend 25% of current territory to receive 25 seconds of normal energy production. Cooldown of 5 minutes.
- **Swarm Frenzy** unlocks at ascension 5. Double worker and scout production for 90 seconds. Cooldown of 8 minutes.

Conversions benefit from permanent Nexus improvements. Overdrive leaves conversion payouts unchanged. Converting resources preserves lifetime records. The server calculates the actual trade at the moment it processes your action.

### Evolution skills

Earn one permanent point per completed ascension, including earlier runs on existing saves. Open **Evolution** after 10 ascensions to spend your first 10 points. A rank costs one point. Rank 5 unlocks the next skill in the path. Each skill has 15 ranks. You can spend a single point or use Max to buy as many ranks as possible. **Refund points** clears the whole tree once per run and leaves cooldowns intact.

- **Metabolism** improves biomass production, larva production and Biomass Conversion.
- **Expansion** improves scout output, reduces building prices and improves Territorial Harvest.
- **Transcendence** improves Nexus output, Overdrive and Frenzy.

### Reproduce the balance study

Run `SEEDS=21 node scripts/balance.mjs > campaigns.csv` with Node 24.12 or newer. For a shorter comparison run `node scripts/balance.mjs active builder passive periodic` with a fixed three-second decision interval. These simulations use the game model in memory, without accessing saves or running a server.

The 21-seed comparison uses 2–5 seconds per decision plus two seconds on changes between action groups. The active and builder profiles share a skill path and construction priorities. Only the active profile uses abilities. Passive and periodic play start each run with three minutes of building and return for 30 seconds every ten minutes. Only periodic uses abilities. The CSV reports seconds to eligibility (`ready`) and seconds to the next reset decision (`total`). Both include construction and upgrade costs.

Median time for 100 ascensions was 55.8 hours for active play, 91.0 for continuous building without abilities, 79.4 for periodic play and 101.0 for passive play. The comparison measures simulated elapsed time. Breaks, player decisions and different builds can change the results.

## Compare players in multiplayer

Hatch your first drone to join the leaderboard. A new browser profile creates a guest colony on its first visit. Opening the game to link a device leaves that guest out of the standings. The server stores your save and identifies your browser with a one-year HTTP-only cookie. On HTTPS or localhost, browsers with Web Locks coordinate simultaneous first visits across tabs. On browsers without Web Locks, open the game in one tab first.

Server rank uses lifetime harvested biomass, including production while away. Spending and ascension keep that total intact. You can also rank by swarm size, biomass per second, territory, energy or ascensions. Equal scores share a place. Rankings, gaps and daily comparisons use 12 significant digits to keep tiny rounding differences from breaking ties. Whole swarm counts within the safe integer range and ascension counts stay exact. This rounding only applies to the leaderboard. For example, two players tied for first leave third place for the next player.

- **Leaders** shows the top 50 players plus your own row. Search keeps the original ranks. Select another player to compare stock, units, buildings and upgrades. Activity logs stay private.
- **Around me** shows up to two players on either side. The gap shows how much you need to tie the next higher score for the selected metric.
- **24h change** compares your rank with the first standings recorded in the same UTC hour yesterday. Positive numbers mean you moved up. A dash means the server lacks a comparable snapshot for your colony.

The open leaderboard refreshes every five seconds.

### Play the same ranked colony on another device

1. On a device that already has the colony, open **Settings → Create code**.
2. On a fresh device, open the **Direct sign-in link** shown in the dialog and choose **Enter code**. This link ends in `/?signin`, contains no code and skips guest registration. If the device already has a colony on this server, use **Settings → Enter code** instead. Sign out of any linked colony first.
3. Enter the code and select **Sign in** within five minutes. Each code works once. Creating a new one cancels the previous one. While open, the dialog checks every five seconds and when you return to the tab. It hides used, replaced and revoked codes.

If the network has reached its limit for new colonies, choose **Enter code** directly on the startup screen. You can link an existing colony without registering a new one. **Retry registration** checks whether the network can create a new colony again.

Keep the code private. Anyone who uses it can play and change your colony. Both devices share one save and leaderboard entry. Changes normally appear within five seconds. If an order conflicts with another device's purchase, check the refreshed prices and try again. Settings follows remote name changes until you start editing. If another device renames the colony while you edit, **Use current name** discards your draft and loads the saved name.

**Sign out** on a linked device to return to its previous colony if its original cookie is still present. **Sign out other devices** in the original browser disconnects every linked device and cancels any pending code. Keep at least one browser signed in. If all cookies expire or are cleared, there is no account recovery.

The GitHub Pages edition remains local. Use [Colony backup](#back-up-or-move-a-colony) to move a solo save.

## Build and publish single player

After running `npm ci`, build the static site from the repository root.

```sh
npm run build:solo
```

The static output goes to `dist-solo` with the project base path `/swarm/`. Serve that directory at `/swarm/` over HTTPS or localhost. The [Pages workflow](.github/workflows/pages.yml) tests and publishes this directory on pushes to `main` in `Endogen/swarm`. You can also run it manually from Actions. The default `npm run build`, `npm start` and Docker commands still build or serve ranked multiplayer using `dist`.

## Run a server

**Upgrading an existing server** — Compose reuses the `colonies` volume automatically. For a custom Docker mount, use `/app/data` as the container path. For a direct Node installation using the previous default location, stop the old server and move the entire `colony/data` directory to `data` at the repository root before starting the new version. If you already set `DATA_DIR`, keep it pointed at the same database directory.

- Use one Node process per database. For direct Node hosting, `HOST` defaults to loopback, `PORT` to 2015 and `DATA_DIR` to `data` when launched from the root scripts. Compose listens on all interfaces by default.
- Put public deployments behind HTTPS and set `SECURE_COOKIE=1`. Set `TRUST_PROXY` to your trusted proxy address or subnet when applicable. Leave it unset for direct connections. Rate limits use the client IP. Behind a proxy without `TRUST_PROXY`, every player shares one limit of 600 requests per minute, enough for only about 25 players.
- Back up the data directory with the service stopped, or use SQLite's online backup facility. Avoid removing the Docker volume when upgrading.
- Game actions use a revision check. The server computes production and costs from elapsed server time and rejects stale or unaffordable actions. Clients cannot post a score. Guest players can create multiple colonies, up to 30 new colonies per IP per hour.
- Sign-in accepts up to 10 attempts per IP per minute. The server stores hashes of the codes and device tokens in SQLite. Each database creates a persistent cookie namespace so independent servers on the same hostname can coexist across ports. On upgrade, the server recognizes valid original and linked cookies and issues scoped replacements automatically. A database copy keeps the same namespace. A linked session expires after one year or on sign-out.
- The server keeps public colony data in memory and recomputes standings at most every two seconds. It remembers worker tiers that reached capacity, invalidates the calculation on each save and yields to other requests during long refreshes. SQLite keeps up to 25 hourly snapshots of player IDs and the six public scores for rank comparisons.
- Ranked servers store a common start time for uncapped offline growth. For a direct upgrade from the capped game, that time is the first launch of the updated server. For servers that ran the first uncapped release, the exact date was never stored. The server uses the start of the earliest retained leaderboard hour, falling back to the current launch if no history remains. This can change projected scores on untouched legacy saves. Already saved uncapped totals are retained.
- Spendable and lifetime biomass can grow past the former 1e200 limit. A medal marks that milestone. Previously discarded production cannot be recovered. Units and other resources still cap at 1e200. Structures, upgrades and ascensions cap at 100 levels. Floating-point rounding can hide small changes at very large values.

## Scope and credits

The [shared catalog](game/catalog.ts) contains all 20 worker tiers, 11 territory tiers and starting resources from the [original Swarm Simulator data](https://github.com/Endogen/swarm/blob/52bb61d04d71d8f75884d814424097e500f7d25c/tables/src/spreadsheet/original-data.json). Both editions call meat biomass and share objectives, structures, upgrades and ascension rules. Neither edition imports classic saves.

Original game by Evan Rosson and contributors. Distributed under [GPLv3](LICENSE). The scene and portraits use original generated artwork. Fonts are Inter and Space Grotesk from Fontsource. Icons are from Tabler and Lucide.

See the [work log](WORKLOG.md) for changes and verification.
