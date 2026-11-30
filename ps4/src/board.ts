/* Copyright (c) 2021-26 MIT 6.102/6.031 course staff, all rights reserved.
 * Reconstructed for self-study from the public ps4 handout.
 * Redistribution of original or derived work requires permission of course staff.
 */

import assert from 'node:assert';
import fs from 'node:fs';

/** One non-empty space: its card, whether it is face up, and who controls it (if anyone). */
type Cell = { card: string, faceUp: boolean, controller: string | undefined };

/** A space on the board: (0,0) is the top-left corner; rows go down, columns go right. */
type Position = { row: number, column: number };

/**
 * What one player is in the middle of:
 * firstCard = the card they currently hold as a first card (if any);
 * previousCards = the 1 or 2 cards from their last completed attempt, which rules 3-A/3-B act on
 *   at their next first flip (empty if none);
 * matched = whether previousCards was a matching pair that they still control;
 * waiting = whether one of their first-card flips is waiting for a card (rule 1-D).
 */
type PlayerState = { firstCard: Position | undefined, previousCards: Position[], matched: boolean, waiting: boolean };

/**
 * A mutable Memory Scramble game board: a rows×columns grid of spaces, each empty or holding a card
 * that is face up or face down and possibly controlled by one player, played by any number of
 * players identified by ID following the rules in the PS4 handout.
 *
 * Safe for concurrent use: any number of async operations (flip, map, watch, look) may be in
 * progress at the same time, and their effects interleave as their specs describe.
 */
export class Board {

    private readonly grid: Array<Array<Cell | undefined>>;
    private readonly players: Map<string, PlayerState>;
    private readonly waiters: Map<string, Array<() => void>>;
    private readonly changeListeners: Array<() => void>;

    // Abstraction function:
    //   AF(grid, players, waiters, changeListeners) = a board with grid.length rows and grid[0].length columns where
    //     space (r,c) is empty if grid[r][c] === undefined; otherwise it holds card grid[r][c].card,
    //     face up iff grid[r][c].faceUp, and controlled by player grid[r][c].controller
    //     (or by no one if undefined);
    //     every player p who has played is a key of players, and players.get(p) is the part of
    //     p's current or previous attempt that rules 2-x and 3-x still need.
    //     A player missing from players has never flipped.
    //     For each key `r,c` of waiters, waiters.get(`r,c`) holds one wake-up function per
    //     pending first-card flip that is waiting (rule 1-D) for the card at (r,c) to be released.
    //     changeListeners holds one wake-up function per pending watch() waiting for the next change.
    // Representation invariant:
    //   grid.length >= 1, and every row has the same length >= 1;
    //   every card is a non-empty string matching /^\S+$/;
    //   a cell with a controller is face up;
    //   every player controls at most 2 cells, and if 2, the two cards are equal;
    //   for each (p, s) in players:
    //     - every Position in s.firstCard / s.previousCards is inside the grid;
    //     - if s.firstCard is defined, that cell is non-empty, face up, controlled by p,
    //       s.matched is false, and s.previousCards is empty;
    //     - s.previousCards has length 0, 1 or 2;
    //     - if s.matched, s.previousCards has 2 positions, both cells non-empty and controlled by p;
    //     - if s.waiting, s.firstCard is undefined, s.previousCards is empty, and s.matched is false;
    //   a cell is controlled by p only if it is p's firstCard or (s.matched and in s.previousCards);
    //   for each (key, list) in waiters: key is `r,c` for a position inside the grid, list is
    //     non-empty, and the cell at (r,c) is non-empty and controlled by some player.
    //   (changeListeners: no constraint.)
    // Safety from rep exposure:
    //   all fields are private and readonly; grid, its row arrays, its Cell objects, players
    //   (with its PlayerState and Position objects), waiters (with its arrays) and changeListeners
    //   are mutable but never returned or passed out; the wake-up functions are only ever called,
    //   never shared; the constructor is private and only called by parseFromFile with a freshly
    //   built grid; every public method returns a string, a number, or a Promise<void|string>.
    // Safety from race conditions:
    //   JavaScript runs one operation at a time, and other operations can only run at an `await`.
    //   Every change to the rep happens in a synchronous stretch of code with no `await` inside, and
    //   checkRep() holds at the end of each stretch, so no operation ever sees a half-done change.
    //   The only `await`s in this class are:
    //   - flipFirstCard waiting for a card (1-D): after waking up it reads the cell again before
    //     acting, because the card may have been removed or taken by another woken flip;
    //   - map waiting for f: it then replaces, in one synchronous step, every card that still has
    //     the old string, so cards that matched still match; it never waits on the board itself;
    //   - watch: it only waits, and changes nothing.
    //   release() is called wherever a card stops being controlled (2-A/2-B, 2-E, 3-A), so a waiting
    //   flip cannot be forgotten; a second-card flip never waits (2-B), so players cannot deadlock
    //   waiting on each other; a player may have at most one waiting flip (state.waiting).

    /**
     * Make a board with all cards face down and uncontrolled.
     * @param grid rows of cards, row-major from the top; must be non-empty, rectangular, every
     *             card a non-empty string with no whitespace. Not kept by this board (copied).
     */
    private constructor(grid: ReadonlyArray<ReadonlyArray<string>>) {
        this.grid = grid.map(row => row.map(card => ({ card, faceUp: false, controller: undefined })));
        this.players = new Map();
        this.waiters = new Map();
        this.changeListeners = [];
        this.checkRep();
    }

    /** Assert the rep invariant. */
    private checkRep(): void {
        // grid: at least 1x1 and rectangular
        const columns = this.grid[0]?.length ?? 0;
        assert(this.grid.length >= 1 && columns >= 1, 'grid must be at least 1x1');
        assert(this.grid.every(row => row.length === columns), 'grid must be rectangular');

        // cells: valid cards; controlled implies face up; count how many cells each player controls
        const controlled = new Map<string, number>();
        for (const row of this.grid) {
            for (const cell of row) {
                if (cell === undefined) { continue; }
                assert(/^\S+$/.test(cell.card), `invalid card: ${cell.card}`);
                if (cell.controller !== undefined) {
                    assert(cell.faceUp, 'a controlled card must be face up');
                    controlled.set(cell.controller, (controlled.get(cell.controller) ?? 0) + 1);
                }
            }
        }

        const inGrid = ({ row, column }: Position): boolean =>
            Number.isInteger(row) && Number.isInteger(column)
            && 0 <= row && row < this.grid.length && 0 <= column && column < columns;
        const cellAt = ({ row, column }: Position): Cell | undefined => this.grid[row]?.[column];

        // players: their state agrees with the grid
        for (const [playerId, state] of this.players) {
            assert(state.previousCards.length <= 2, 'at most 2 previous cards');
            assert(state.previousCards.every(inGrid), 'previous cards must be inside the grid');
            if (state.waiting) {
                assert(state.firstCard === undefined && state.previousCards.length === 0 && !state.matched,
                       'a waiting player holds no first card and has no previous cards');
            }
            let expectedControlled = 0;
            if (state.firstCard !== undefined) {
                assert(inGrid(state.firstCard), 'first card must be inside the grid');
                const first = cellAt(state.firstCard);
                assert(first !== undefined && first.faceUp && first.controller === playerId,
                       'first card must be on the board, face up, and controlled by its player');
                assert(!state.matched && state.previousCards.length === 0,
                       'a player holding a first card has no previous cards');
                expectedControlled = 1;
            }
            if (state.matched) {
                const [a, b] = state.previousCards.map(cellAt);
                assert(state.previousCards.length === 2 && a !== undefined && b !== undefined,
                       'a matched pair is 2 cards still on the board');
                assert(a.controller === playerId && b.controller === playerId,
                       'a matched pair is controlled by its player');
                assert(a.card === b.card, 'a matched pair must have equal cards');
                expectedControlled = 2;
            }
            assert.strictEqual(controlled.get(playerId) ?? 0, expectedControlled,
                               `${playerId} controls the wrong number of cards`);
            controlled.delete(playerId);
        }
        assert.strictEqual(controlled.size, 0, 'every controller must be a player in players');

        // waiters: only on controlled cards inside the grid
        for (const [key, list] of this.waiters) {
            const match = /^(\d+),(\d+)$/.exec(key);
            assert(match !== null, `bad waiters key: ${key}`);
            const position = { row: parseInt(match[1]!), column: parseInt(match[2]!) };
            assert(inGrid(position), `waiters key outside the grid: ${key}`);
            assert(list.length > 0, `empty wait list for ${key}`);
            assert(cellAt(position)?.controller !== undefined, `waiting on a card nobody controls: ${key}`);
        }
    }

    /**
     * @param position a space on this board
     * @returns the key of `position` in waiters
     */
    private static waitKey({ row, column }: Position): string {
        return `${row},${column}`;
    }

    /**
     * Wait until the card at `position` is released or removed. Does not busy-wait: the returned
     * promise is fulfilled by a later call to release(position).
     *
     * @param position a space whose card is currently controlled by some player
     * @returns a promise that fulfills the next time the card at `position` stops being controlled
     *          (given up, or removed from the board); it never rejects
     */
    private waitForRelease(position: Position): Promise<void> {
        const { promise, resolve } = Promise.withResolvers<void>();
        const key = Board.waitKey(position);
        const list = this.waiters.get(key) ?? [];
        list.push(resolve);
        this.waiters.set(key, list);
        return promise;
    }

    /**
     * Wake every flip waiting for the card at `position`. Each woken flip must check the space
     * again, because the card may be gone or taken by another woken flip.
     * Must be called whenever the card at `position` stops being controlled.
     *
     * @param position a space whose card was just given up or removed
     */
    private release(position: Position): void {
        const key = Board.waitKey(position);
        const list = this.waiters.get(key) ?? [];
        this.waiters.delete(key);
        for (const wake of list) {
            wake();
        }
    }

    /**
     * Look at the board from one player's perspective.
     *
     * @param playerId ID of the player looking; a nonempty string of alphanumeric or underscore characters
     * @returns the board state as `ROWxCOLUMN\n` followed by one line per space, row-major from the top-left,
     *          each terminated by `\n`: `none` (empty), `down` (face down), `my CARD` (face up and
     *          controlled by playerId), or `up CARD` (face up, controlled by another player or no one)
     */
    public look(playerId: string): string {
        this.checkRep();
        let result = `${this.rows}x${this.columns}\n`;
        for(let i=0; i<this.rows; i++) {
            for(let j=0; j<this.columns; j++) {
                if(this.grid[i]![j]?.card === undefined) {
                    result += 'none';
                }
                else if(this.grid[i]![j]?.controller === playerId) {
                    // add my card
                    result += `my ${this.grid[i]![j]?.card}`;
                }
                else if(this.grid[i]![j]?.faceUp === true) {
                    // add up 
                    result += `up ${this.grid[i]![j]?.card}`;
                }
                else {
                    // add down
                    result += 'down';
                }
                result += '\n';
            }
        }
        return result;
    }

    /**
     * Player playerId tries to flip the card at (row, column), following the gameplay rules in the
     * PS4 handout:
     *  - if playerId does not currently control a first card, this is a first-card flip: first finish
     *    their previous attempt (rules 3-A, 3-B), then apply rules 1-A to 1-D;
     *  - otherwise it is a second-card flip: apply rules 2-A to 2-E.
     * If another player controls the card on a first-card flip (1-D), waits until that card is given
     * up or removed, then tries again; other operations continue normally while it waits.
     *
     * @param playerId ID of the player flipping; a nonempty string of alphanumeric or underscore characters
     * @param row row of the card; an integer in [0, number of rows)
     * @param column column of the card; an integer in [0, number of columns)
     * @returns (a promise for) the board state after the flip from playerId's perspective, in the
     *          format of look()
     * @throws Error (in a rejected promise) if the flip fails: no card there (1-A, 2-A, including a
     *         card removed while this flip waited), the card is controlled by any player on a second
     *         flip (2-B), or playerId already has a first-card flip waiting (then nothing changes).
     *         On 2-A/2-B, playerId has given up control of their first card, which stays face up.
     */
    public async flip(playerId: string, row: number, column: number): Promise<string> {
        const state = this.players.get(playerId)
            ?? { firstCard: undefined, previousCards: [], matched: false, waiting: false };
        this.players.set(playerId, state);
        if (state.waiting) {
            throw new Error(`${playerId} is already waiting for a card`);
        }

        if (state.firstCard === undefined) {
            this.finishPreviousAttempt(state);
            await this.flipFirstCard(playerId, state, row, column);
        } else {
            this.flipSecondCard(playerId, state, state.firstCard, row, column);
        }
        this.checkRep();
        return this.look(playerId);
    }

    /**
     * Finish a player's previous attempt, before they flip a new first card (rules 3-A, 3-B):
     * a matched pair they still control is removed; otherwise each of their previous cards that is
     * still on the board, face up, and not controlled by anyone turns face down.
     * Afterwards the player has no previous cards. Notifies watchers once if any card changed.
     *
     * @param state the player's state; must not hold a first card
     */
    private finishPreviousAttempt(state: PlayerState): void {
        let changed = false;
        for (const { row, column } of state.previousCards) {
            const cell = this.grid[row]![column];
            if (state.matched) {
                this.grid[row]![column] = undefined;                                       // 3-A
                this.release({ row, column });
                changed = true;
            } else if (cell !== undefined && cell.faceUp && cell.controller === undefined) {
                cell.faceUp = false;                                                       // 3-B
                changed = true;
            }
        }
        state.previousCards = [];
        state.matched = false;
        if (changed) {
            this.notifyChange();
        }
    }

    /**
     * A player holding no first card tries to take the card at (row, column) (rules 1-A to 1-D).
     * If another player controls the card (1-D), waits until it is given up or removed, then
     * tries again; other operations on the board continue normally while this one waits, and
     * state.waiting is true meanwhile. Notifies watchers if the card turns face up (1-B).
     *
     * @param playerId ID of the player
     * @param state playerId's state; must not hold a first card or previous cards, and not be waiting
     * @param row row of the card, in [0, rows)
     * @param column column of the card, in [0, columns)
     * @returns a promise that fulfills once playerId controls the card at (row, column)
     * @throws Error (in a rejected promise) if there is no card there (1-A), including when the card
     *         is removed while this flip is waiting; the board is then unchanged by this flip
     */
    private async flipFirstCard(playerId: string, state: PlayerState, row: number, column: number): Promise<void> {
        state.waiting = true;
        try {
            while (true) {
                const cell = this.grid[row]![column];
                if (cell === undefined) {
                    throw new Error(`no card at (${row},${column})`);                          // 1-A
                }
                if (cell.controller === undefined) {
                    const wasDown = !cell.faceUp;
                    cell.faceUp = true;                                                        // 1-B / 1-C
                    cell.controller = playerId;
                    state.waiting = false;
                    state.firstCard = { row, column };
                    if (wasDown) {
                        this.notifyChange();
                    }
                    return;
                }
                await this.waitForRelease({ row, column });                                    // 1-D
            }
        } finally {
            state.waiting = false;
        }
    }

    /**
     * A player holding first card `first` tries to flip a second card at (row, column)
     * (rules 2-A to 2-E). Afterwards the player holds no first card, and their previous cards
     * are the cards of this attempt. Notifies watchers if the second card turns face up (2-C).
     *
     * @param playerId ID of the player
     * @param state playerId's state; its firstCard must be `first`
     * @param first position of the player's first card
     * @param row row of the second card, in [0, rows)
     * @param column column of the second card, in [0, columns)
     * @throws Error if there is no card there (2-A) or any player controls it, including
     *         playerId (2-B); playerId has then given up control of the first card, which stays face up
     */
    private flipSecondCard(playerId: string, state: PlayerState, first: Position,
                           row: number, column: number): void {
        const firstCell = this.grid[first.row]![first.column]!;   // safe: RI says the firstCard cell exists
        const cell = this.grid[row]![column];
        state.firstCard = undefined;

        if (cell === undefined || cell.controller !== undefined) {
            firstCell.controller = undefined;                                                  // 2-A / 2-B
            this.release(first);
            state.previousCards = [first];
            throw new Error(`cannot flip (${row},${column}) as a second card`);
        }

        const wasDown = !cell.faceUp;
        cell.faceUp = true;                                                                    // 2-C
        state.previousCards = [first, { row, column }];
        if (cell.card === firstCell.card) {
            cell.controller = playerId;                                                        // 2-D
            state.matched = true;
        } else {
            firstCell.controller = undefined;                                                  // 2-E
            this.release(first);
        }
        if (wasDown) {
            this.notifyChange();
        }
    }

    /**
     * Wait for the next change to the board: a card turning face up or face down, being removed,
     * or changing from one string to a different string. Taking or giving up control of a card
     * without turning it, failed flips, and look() are not changes.
     *
     * @returns a promise that fulfills at the next change to this board; it never rejects
     */
    public watch(): Promise<void> {
        const { promise, resolve } = Promise.withResolvers<void>();
        this.changeListeners.push(resolve);
        return promise;
    }

    /**
     * Wake every pending watch(). Must be called once after every synchronous step that changes
     * the board, as defined in watch().
     */
    private notifyChange(): void {
        const listeners = this.changeListeners.splice(0);
        for (const wake of listeners) {
            wake();
        }
    }

    /**
     * Replace every card on the board with f(card), without changing whether it is face up or down,
     * who controls it, or anything else about the game. f is called once per distinct card string on
     * the board when map is called.
     *
     * Interleaves with other operations: while map waits for f, other operations (including other
     * maps and this player's own operations) run normally and do not wait for this map.
     * Pairwise consistent: all cards with the same string are replaced in one atomic step, so cards
     * that match each other when map starts are never observed not matching while it runs.
     * If the board changed while f was running, this map replaces the cards that have the old string
     * at the moment f's result arrives, and never replaces the same card twice.
     * Notifies watchers once for each step that changes some card's string.
     *
     * @param f a mathematical function from cards to cards: for a legal card c, f(c) must be (a promise
     *          for) a legal card (non-empty, no whitespace), the same every time for the same c
     * @returns a promise that fulfills when every card has been replaced
     * @throws Error (in a rejected promise) if f rejects; the replacements already made stay
     */
    public async map(f: (card: string) => Promise<string>): Promise<void> {
        const cards = new Set<string>();
        for (const row of this.grid) {
            for (const cell of row) {
                if (cell !== undefined) {
                    cards.add(cell.card);
                }
            }
        }
        const replaced = new Set<Cell>();
        await Promise.all([...cards].map(async card => {
            const replacement = await f(card);
            this.replaceAll(card, replacement, replaced);
        }));
    }

    /**
     * In one atomic step, replace the string of every card on the board that is `from` and is not
     * in `replaced` with `to`, and add those cards to `replaced`. Notifies watchers if any string
     * actually changed.
     *
     * @param from card string to replace
     * @param to replacement card string; non-empty, no whitespace
     * @param replaced cards already handled by the current map call; mutated
     */
    private replaceAll(from: string, to: string, replaced: Set<Cell>): void {
        let changed = false;
        for (const row of this.grid) {
            for (const cell of row) {
                if (cell !== undefined && cell.card === from && !replaced.has(cell)) {
                    replaced.add(cell);
                    if (to !== from) {
                        cell.card = to;
                        changed = true;
                    }
                }
            }
        }
        if (changed) {
            this.notifyChange();
        }
        this.checkRep();
    }

    /** @returns number of rows of this board, >= 1 */
    public get rows(): number {
        return this.grid.length;
    }

    /** @returns number of columns of this board, >= 1 */
    public get columns(): number {
        return this.grid[0]!.length;
    }

    /**
     * @returns a human-readable view of the whole board, for debugging: the `ROWxCOLUMN` size, then
     *          one line per row, each space shown as `-` (empty), `CARD:down`, `CARD:up`
     *          (face up, uncontrolled), or `CARD:PLAYER` (face up, controlled by PLAYER),
     *          separated by spaces
     */
    public toString(): string {
        const rows = this.grid.map(row => row.map(cell => {
            if (cell === undefined) { return '-'; }
            const state = cell.controller ?? (cell.faceUp ? 'up' : 'down');
            return `${cell.card}:${state}`;
        }).join(' '));
        return `${this.rows}x${this.columns}\n` + rows.join('\n');
    }

    /**
     * Make a new board by parsing a file.
     *
     * PS4 instructions: the specification of this method may not be changed.
     *
     * @param filename path to game board file
     * @returns (a promise for) a new board with the size and cards from the file
     * @throws Error (in a rejected promise) if the file cannot be read or is not a valid game board
     */
    public static async parseFromFile(filename: string): Promise<Board> {
        const content = await fs.promises.readFile(filename, {encoding: 'utf-8'});
        const lines: Array<string> = content.split(/\r?\n/);
        
        if(lines[lines.length-1] !== '') {
            throw new Error('last line is not empty');
        }
        lines.pop(); // delete the last empty line
        
        const regex: RegExp = /^([0-9]+)x([0-9]+)$/;
        const header = lines.shift();
        
        if(header === undefined) {
            throw new Error('header is undefined');
        }
        
        const match = regex.exec(header);
        if(match === null) {
            throw new Error('first line is not valid');
        }
        
        const rows = parseInt(match[1]!);
        const columns = parseInt(match[2]!);

        if(rows < 1 || columns < 1) {
            throw new Error('rows and columns has invalid size');
        }

        if(lines.length !== rows*columns) {
            throw new Error('card length is invalid');
        }

        if (!lines.every(card => /^\S+$/.test(card))) {
            throw new Error('every card must be nonempty with no whitespace');
        }

        const grid: Array<Array<string>> = [];
        for(let row=0; row<rows; row++) {
            grid.push(lines.slice(row*columns, (row + 1)*columns));
        }
        return new Board(grid);
    }
}
