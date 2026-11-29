/* Copyright (c) 2021-26 MIT 6.102/6.031 course staff, all rights reserved.
 * Reconstructed for self-study from the public ps4 handout.
 * Redistribution of original or derived work requires permission of course staff.
 */

import assert from 'node:assert';
import fs from 'node:fs';
import { Board } from '../src/board.ts';


/**
 * Tests for the Board abstract data type.
 */
describe('Board', function () {

    // Testing strategy
    //   TODO

    // TODO tests for Board operations

    it('TODO remove this example: parseFromFile on a missing file rejects', async function () {
        await assert.rejects(Board.parseFromFile('boards/no-such-file.txt'));
    });
});


/**
 * Example test case that uses async/await to test an asynchronous function.
 * Feel free to delete these example tests.
 */
describe('async test cases', function () {

    it('reads a file asynchronously', async function () {
        const fileContents = (await fs.promises.readFile('boards/ab.txt')).toString();
        assert(fileContents.startsWith('5x5'));
    });
});
