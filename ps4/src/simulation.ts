/* Copyright (c) 2021-26 MIT 6.102/6.031 course staff, all rights reserved.
 * Reconstructed for self-study from the public ps4 handout.
 * Redistribution of original or derived work requires permission of course staff.
 */

import assert from 'node:assert';
import { randomBytes } from 'node:crypto';
import seedrandom from 'seedrandom';
import { Board } from './board.ts';

/**
 * Example code for simulating a game.
 *
 * PS4 instructions: you may use, modify, or remove this file,
 *   completing it is recommended but not required.
 *
 * Run with: npm run simulation
 *
 * @throws Error if an error occurs reading or parsing the board
 */
async function simulationMain(): Promise<void> {
    const filename = 'boards/ab.txt';
    const board: Board = await Board.parseFromFile(filename);
    const players = 1;           // Problem 3: increase to simulate concurrent players
    const tries = 10;            // number of (first card, second card) attempts per player
    const maxDelayMilliseconds = 100;

    // pick a fresh seed each run; reuse a printed seed to replay the same "random" game
    const seed = randomBytes(8).toString('hex');
    const random = seedrandom(seed);
    console.log({ filename, players, tries, maxDelayMilliseconds, seed });

    /** @returns a pseudorandom integer in [0, max), from the seeded generator */
    function randomInt(max: number): number {
        return Math.floor(random() * max);
    }

    /** @returns a promise that fulfills after a pseudorandom delay in [0, maxDelayMilliseconds) */
    function randomDelay(): Promise<void> {
        return timeout(random() * maxDelayMilliseconds);
    }

    // start up one or more players as concurrent asynchronous function calls
    const playerPromises: Array<Promise<void>> = [];
    for (let ii = 0; ii < players; ++ii) {
        playerPromises.push(player(ii));
    }
    // wait for all the players to finish (unless one throws an exception)
    await Promise.all(playerPromises);

    /** @param playerNumber player to simulate */
    async function player(playerNumber: number): Promise<void> {
        // TODO set up this player on the board if necessary
        const playerId = `player${playerNumber}`;
        const rows = board.rows;
        const columns = board.columns;

        for (let jj = 0; jj < tries; ++jj) {
            try {
                await randomDelay();
                // TODO try to flip over a first card at (randomInt(size), randomInt(size))
                //      which might wait until this player can control that card
                await board.flip(playerId, randomInt(rows), randomInt(columns));

                await randomDelay();
                // TODO and if that succeeded,
                //      try to flip over a second card at (randomInt(size), randomInt(size))
                await board.flip(playerId, randomInt(rows), randomInt(columns));
            } catch (err) {
                console.error('attempt to flip a card failed:', err);
            }
        }
    }
}

/**
 * @param milliseconds duration to wait
 * @returns a promise that fulfills no less than `milliseconds` after timeout() was called
 */
async function timeout(milliseconds: number): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<void>();
    setTimeout(resolve, milliseconds);
    return promise;
}

void assert;
void simulationMain();
