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
    //       and s.matched is false;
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
        // TODO assert each RI clause above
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
        throw new Error('not implemented yet');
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
        throw new Error('not implemented yet');
    }

    /** @returns number of rows of this board, >= 1 */
    public get rows(): number {
        throw new Error('not implemented yet');
    }

    /** @returns number of columns of this board, >= 1 */
    public get columns(): number {
        throw new Error('not implemented yet');
    }

    /** @returns a human-readable view of the whole board (all cards, face state, controllers), for debugging */
    public toString(): string {
        throw new Error('not implemented yet');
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
        throw new Error('parseFromFile not implemented');
    }
}

// silence unused-import warnings until you use them
void assert;
void fs;
