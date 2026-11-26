# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Layout

Two halves that talk over WebSocket:
- `src/main/java/...` — Java 8 + Netty backend (the original project). Entry: `lonelylang.com.server.ServerStart`.
- `frontend/` — TypeScript + Vite client (zero runtime deps). Has its own `frontend/README.md` and `frontend/PROTOCOL.md`.

`frontend/PROTOCOL.md` is the wire contract and the **source of truth for backend quirks** — read it before touching anything that crosses the WebSocket boundary. It documents defects found by reading the backend line-by-line, including ones that were fixed.

## Commands

Backend (needs JDK 8 + Maven). `mvn` is often not on PATH in non-login shells — use `/opt/maven/latest/bin/mvn` if `mvn` is missing.
```bash
mvn compile                                   # build to target/classes
java -cp target/classes:<deps> lonelylang.com.server.ServerStart 8085   # run (arg = port, default 8080)
frontend/run-backend.sh 8085                  # does both, with a javac fallback if Maven can't fetch plugins
```
`netty-all` is an aggregator POM — its code lives in transitive submodule jars, so a manual `javac` classpath needs the whole `~/.m2` netty set, not just netty-all.jar.

Frontend (from `frontend/`):
```bash
npm run dev            # vite on 5173; proxies /ratel → backend on 8085 (see vite.config.ts)
npm test               # parse + flow(legacy) + flow(strict)
npm run test:parse     # just the protocol-parser tests
npm run test:flow -- --strict   # just one flow mode
npm run mock           # Node WS server that mirrors the backend protocol (no Java needed)
npm run ui             # headless-Chrome DOM smoke test, screenshots to .shots/
npx tsc --noEmit       # typecheck (also runs inside npm run build)
```
`scripts/flow.test.ts` spawns `mock/server.ts` itself on fixed ports 18080/18081 — if it fails with turn/bidding timeouts, a stale process is holding those ports (`lsof -nP -iTCP:18080 -sTCP:LISTEN`).

## Backend architecture (the non-obvious part)

**Reflection-based event dispatch.** A client message is `{"code": "<EnumName>", "data": "<string>"}`. `WebSocketTransferHandler` maps `ServerEventCode.valueOf(code)` → `ServerEventListener.get(code)` → `Class.forName(LISTENER_PREFIX + code.name())` → instantiates and calls `.call(client, data)`. So **the enum name, the listener class name, and `LISTENER_PREFIX` must all agree** — a mismatch yields `ClassNotFoundException` → `null.call()` → NPE, and the connection stays open but every business event silently no-ops (only heartbeats survive). This was an actual committed bug (`LISTENER_PREFIX` had the wrong package). When adding an event: add the enum constant AND a class named exactly `ServerEventListener_<ENUM_NAME>` in `lonelylang.com.server.event`.

**`data` is not consistently JSON.** Three formats coexist (see PROTOCOL.md §3): real Gson JSON, Java `Map.toString()` (`{k=v, k2=v2}`), and hand-quoted `Map.toString()` (`{"roomId"="1"}`, sometimes with leading-space keys like `" current_score"`). `frontend/src/protocol/parse.ts` is a tolerant parser that handles all three; the backend emits whichever a given handler happened to build. Don't assume a payload is JSON.

**State is in-memory and shared.** `ServerContext` holds `ROOM_MAP` / `CLIENT_SIDE_MAP` / id counters. There is no DB, no auth, no reconnect state. `Room`/`ClientSide` form a linked ring via `next`/`pre`.

**Thread-safety gotchas (Netty runs handlers on multiple event-loop threads):**
- `PokerHelper.pokers54` is a static shared deck — `distributePoker()` must copy before shuffling or concurrent games deal duplicate cards.
- `Room.clientSideList` is a plain `LinkedList`; concurrent joins need `synchronized(room)` around the add + auto-start block or `LinkedList$ListItr` NPEs.
- Several handlers have a `for (client1 : list) pushToClient(client, ...)` pattern where the loop variable is unused and the wrong channel is targeted — broadcasts go only to the sender.

**Game rules live in `PokerHelper`** (17 hand types, compare, spring/bomb/rocket multipliers). `frontend/src/game/rules.ts` deliberately **mirrors** it branch-for-branch, including quirks (straights all map to `SINGLE_STRAIGHT`; `parseScore` returns -1 for straights so straights can't beat straights). Keep them in sync — divergence makes the client's local pre-validation disagree with the server.

## Frontend architecture

`Store` (`src/state/store.ts`) is the single state machine that absorbs every protocol defect so the UI stays honest about what the server actually sends. `Transport` (`src/net/transport.ts`) handles connect/reconnect/heartbeat; `src/net/timers.ts` makes both runnable under Node (tests) as well as the browser.

**Two protocol modes, auto-detected.** The backend historically broadcast a play only to the player who played (and without the cards). The client probes each `CODE_SHOW_POKERS` for `played`/`remain`/`sellerId`: present → "enhanced" mode (full opponent visibility, can reach settlement); absent → "basic" mode (manual turn advance, may not reach settlement). `mock/server.ts --strict` reproduces the patched/broadcast behavior; default mock reproduces the legacy defect. This is why tests run in both modes.

`bots.mjs`/`e2e-real.mjs` drive the **real** `Store`/`Transport`/`rules` against the real backend — they are not parallel implementations, so a passing bot game proves the client logic, not a test double.
