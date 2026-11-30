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
 * matched = whether previousCards was a matching pair that they still control.
 */
type PlayerState = { firstCard: Position | undefined, previousCards: Position[], matched: boolean };

/**
 * A mutable Memory Scramble game board: a rows×columns grid of spaces, each empty or holding a card
 * that is face up or face down and possibly controlled by one player, played by any number of
 * players identified by ID following the rules in the PS4 handout.
 */
export class Board {

    private readonly grid: Array<Array<Cell | undefined>>;
    private readonly players: Map<string, PlayerState>;

    // Abstraction function:
    //   AF(grid, players) = a board with grid.length rows and grid[0].length columns where
    //     space (r,c) is empty if grid[r][c] === undefined; otherwise it holds card grid[r][c].card,
    //     face up iff grid[r][c].faceUp, and controlled by player grid[r][c].controller
    //     (or by no one if undefined);
    //     every player p who has played is a key of players, and players.get(p) is the part of
    //     p's current or previous attempt that rules 2-x and 3-x still need.
    //     A player missing from players has never flipped.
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
    //   a cell is controlled by p only if it is p's firstCard or (s.matched and in s.previousCards).
    // Safety from rep exposure:
    //   all fields are private and readonly; grid, its row arrays, its Cell objects, and players
    //   (with its PlayerState and Position objects) are mutable but never returned or passed out;
    //   the constructor is private and only called by parseFromFile with a freshly built grid;
    //   every public method returns a string or number (immutable).

    /**
     * Make a board with all cards face down and uncontrolled.
     * @param grid rows of cards, row-major from the top; must be non-empty, rectangular, every
     *             card a non-empty string with no whitespace. Not kept by this board (copied).
     */
    private constructor(grid: ReadonlyArray<ReadonlyArray<string>>) {
        this.grid = grid.map(row => row.map(card => ({ card, faceUp: false, controller: undefined })));
        this.players = new Map();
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
     *
     * @param playerId ID of the player flipping; a nonempty string of alphanumeric or underscore characters
     * @param row row of the card; an integer in [0, number of rows)
     * @param column column of the card; an integer in [0, number of columns)
     * @returns the board state after the flip from playerId's perspective, in the format of look()
     * @throws Error if the flip fails: no card there (1-A, 2-A), the card is controlled by another
     *         player on a first flip (1-D, until waiting is added in Problem 3), or the card is
     *         controlled by any player on a second flip (2-B). On 2-A/2-B, playerId has given up
     *         control of their first card, which stays face up.
     */
    public flip(playerId: string, row: number, column: number): string {
        const state = this.players.get(playerId) ?? { firstCard: undefined, previousCards: [], matched: false };
        this.players.set(playerId, state);

        if (state.firstCard === undefined) {
            this.finishPreviousAttempt(state);
            this.flipFirstCard(playerId, state, row, column);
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
     * Afterwards the player has no previous cards.
     *
     * @param state the player's state; must not hold a first card
     */
    private finishPreviousAttempt(state: PlayerState): void {
        for (const { row, column } of state.previousCards) {
            const cell = this.grid[row]![column];
            if (state.matched) {
                this.grid[row]![column] = undefined;                                       // 3-A
            } else if (cell !== undefined && cell.faceUp && cell.controller === undefined) {
                cell.faceUp = false;                                                       // 3-B
            }
        }
        state.previousCards = [];
        state.matched = false;
    }

    /**
     * A player holding no first card tries to take the card at (row, column) (rules 1-A to 1-D).
     *
     * @param playerId ID of the player
     * @param state playerId's state; must not hold a first card or previous cards
     * @param row row of the card, in [0, rows)
     * @param column column of the card, in [0, columns)
     * @throws Error if there is no card there (1-A) or another player controls it
     *         (1-D, until waiting is added in Problem 3); the board is then unchanged
     */
    private flipFirstCard(playerId: string, state: PlayerState, row: number, column: number): void {
        const cell = this.grid[row]![column];
        if (cell === undefined) {
            throw new Error(`no card at (${row},${column})`);                                  // 1-A
        }
        if (cell.controller !== undefined) {
            throw new Error(`card at (${row},${column}) is controlled by another player`);     // 1-D
        }
        cell.faceUp = true;                                                                    // 1-B / 1-C
        cell.controller = playerId;
        state.firstCard = { row, column };
    }

    /**
     * A player holding first card `first` tries to flip a second card at (row, column)
     * (rules 2-A to 2-E). Afterwards the player holds no first card, and their previous cards
     * are the cards of this attempt.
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
            state.previousCards = [first];
            throw new Error(`cannot flip (${row},${column}) as a second card`);
        }

        cell.faceUp = true;                                                                    // 2-C
        state.previousCards = [first, { row, column }];
        if (cell.card === firstCell.card) {
            cell.controller = playerId;                                                        // 2-D
            state.matched = true;
        } else {
            firstCell.controller = undefined;                                                  // 2-E
        }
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

// silence unused-import warnings until you use them
void assert;
void fs;
