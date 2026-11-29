# Problem Set 4: Memory Scramble (6.102 Spring 2026)

Source: https://web.mit.edu/6.102/www/sp26/psets/ps4/ (summarized; specs from the public [API docs](https://web.mit.edu/6.102/www/sp26/psets/ps4/doc/)).

> The official starter repo lives on github.mit.edu (MIT login only), so this folder is a
> **reconstruction**: `Board.parseFromFile` and the four `commands.ts` functions have the exact
> signatures and specs from the public docs. The provided code (`server.ts`, `main.ts`,
> `simulation.ts`, `public/index.html`) is rewritten by hand to the handout's description, so the
> in-file comments differ from the original. `boards/perfect.txt` and `boards/hearts.txt` come from the
> handout; `ab.txt` and `zoom.txt` are stand-ins. Didit doesn't apply to you.

## Goals
Practice **concurrency with a shared mutable ADT**: a networked multiplayer Memory game where players
flip cards at the same time instead of taking turns. Lots of design freedom: you must keep the specs of
`parseFromFile` and the `commands.ts` functions; everything else may be rewritten.

## Setup
```bash
npm install                         # once (express, seedrandom)
npm test                            # compile + run all Mocha tests
npm start 8080 boards/perfect.txt   # game server; open http://localhost:8080 (several tabs = several players)
npm run simulation                  # simulated random game(s), src/simulation.ts
npm run coverage                    # tests + coverage report
npm run lint                        # ESLint
```
Imports use the course's `.ts` style (`'./board.ts'`). Coordinates are **(row, column)**, (0,0) top left.

## The game

**Card**: a nonempty string with no whitespace (`🦄`, `M`, `√-1`). Two cards match if their strings are equal.
All cards start face down.

**Board file**
```
BOARD_FILE ::= ROW "x" COLUMN NEWLINE (CARD NEWLINE)+
CARD ::= [^\s\n\r]+
ROW ::= INT
COLUMN ::= INT
INT ::= [0-9]+
NEWLINE ::= "\r"? "\n"
```
Exactly ROW×COLUMN newline-terminated cards, read across each row from the top. Use `split`/`match`,
not a parser generator, and `fs.promises.readFile` (the promise version).

**Board state** (every command's response, from the requesting player's view)
```
BOARD_STATE ::= ROW "x" COLUMN NEWLINE (SPOT NEWLINE)+
SPOT ::= "none" | "down" | "up " CARD | "my " CARD
```
`none` = no card, `down` = face down, `up` = face up, controlled by another player or nobody,
`my` = face up and controlled by the requesting player.

### Rules
**First card** (player tries a space):
- **1-A** no card there: fails.
- **1-B** face down: turns face up, player controls it.
- **1-C** face up, not controlled: stays up, player controls it.
- **1-D** face up, controlled by another player: **waits** (contends for control at the next chance).

**Second card** (player controls a first card):
- **2-A** no card there: fails, and player gives up control of the first card (it stays face up).
- **2-B** face up and controlled by anyone (even themselves): fails **without waiting** (avoids deadlock), gives up the first card.
- Otherwise: **2-C** face down turns face up; **2-D** same as first card: match, player keeps control of both;
  **2-E** different: player gives up control of both (both stay face up).

**Next first card** finishes the previous play first:
- **3-A** previous pair matched: both removed, control released.
- **3-B** otherwise: each of those cards that is still on the board, face up, and not controlled by anyone turns face down.

Failures (1-A, 2-A, 2-B) don't end the game; the player keeps playing. While one player waits, others play
normally. You choose which actions are atomic, but the board may never be inconsistent (two controllers of
one card, a face-down card that someone controls).

Example game (3×3 hearts, `boards/hearts.txt`): Alice flips (0,0) ❤️ (1-B). Bob and Charlie try (0,0) and wait (1-D).
Alice flips (2,2) 💜, no match (2-E). Bob gets (0,0) (1-C). Alice flips (1,1) 💛: ❤️ stays up (Bob controls it),
💜 turns down (3-B). Bob flips (0,2) ❤️: match (2-D). Bob flips (1,0) 💚: his ❤️❤️ are removed (3-A).
Charlie finally gets his turn at (0,0), but it's empty (1-A).

## Files
| File | What |
|---|---|
| `src/board.ts` | **you write**: the mutable, concurrency-safe `Board` ADT. Keep `parseFromFile`'s spec |
| `src/commands.ts` | `look`, `flip`, `map`, `watch`: **fixed specs**, bodies are glue only (≤3 lines, no `if`/loops/string work) |
| `src/server.ts` | provided express server. Routes: `/look/<player>`, `/flip/<player>/<row>,<col>` (409 on failure), `/replace/<player>/<from>/<to>`, `/watch/<player>` |
| `src/main.ts` | provided: `npm start PORT FILE` |
| `src/simulation.ts` | skeleton random-player simulation with seeded `seedrandom`; fill in the TODOs |
| `public/index.html` | provided web UI (click to flip, replace cards, polling/watching switch) |
| `test/board.test.ts` | your Board tests (use `assert.rejects` for failing flips) |
| `boards/` | board files |

Player IDs: nonempty strings of letters, digits, `_`.

## Problems
1. **Game board**: specify, test, implement a mutable `Board` (and any other ADTs, e.g. `Player`).
   Spec for every class and method; AF, RI, safety from rep exposure; `checkRep()`, `toString()`.
   **Iterate**: synchronous Board first (only `parseFromFile` async). Fill in `simulation.ts`.
2. **Connect to the web server**: implement `look()` and `flip()` as glue. A failed flip = rejected promise
   (throw inside an async function). If a command needs logic, your Board operations aren't powerful enough.
   Then play at `http://localhost:8080`.
3. **Concurrent players**: make Board async; waiting (1-D) uses promises (`Promise.withResolvers`, `Deferred`
   from Reading 16), **never busy-waiting**, and **no `timeout()` in implementation code**. Test interleavings
   with short `timeout(0/1)` in tests. Increase `players` in the simulation; it must not hang forever wrongly
   (but a player waiting on a never-released matched pair is expected to keep waiting).
4. **Changing cards**: `map(board, player, f)` replaces every card with `await f(card)`; face up/down and
   control unchanged. Must interleave with other commands (including other `map`s, same player), never make
   them wait. **Pairwise consistency**: cards that match at the start of a `map` must never be seen not
   matching while it runs. `f` is a mathematical function, not necessarily one-to-one.
5. **Board events**: `watch(board, player)` waits for the next change (card turns up/down, removed, or
   changes string) and returns the new state. Control changes alone or failed flips are *not* changes. A
   waiting `watch` must not block that player's other commands. Choose one-shot promise or callback listeners.
   Then switch the web UI to "update by watching".

**Before you're done**: TypeDoc specs everywhere, AF/RI/SRE for every ADT, `@inheritdoc` on interface
methods, `equalValue()` for immutable types, `toString()`, a principled test suite per type, promises not
busy-waits.

**Grading** (for reference): ~30% alpha auto + ~20% alpha manual + ~25% beta auto + ~25% beta manual.
Alpha focuses on moves made in series (no concurrency); beta covers full concurrency.
