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
    //
    // parseFromFile():
    //   size: 1x1, square (3x3), non-square (rows != columns)
    //   cards: ASCII, emoji / multi-code-unit, repeated cards
    //   line endings: \n, \r\n
    //   invalid: file missing, bad header, fewer cards than ROWxCOLUMN, more cards,
    //            card containing whitespace, empty card line
    //   (rows/columns are checked as part of every valid parseFromFile test)
    //
    // look():
    //   spots present in the result: none, down, up CARD, my CARD
    //   looking player: has never played, controls cards, other player controls cards
    //
    // flip(), first card:
    //   1-A empty space; 1-B face down; 1-C face up and uncontrolled; 1-D controlled by another (throws for now)
    // flip(), second card:
    //   2-A empty space; 2-B controlled by another player, controlled by self (same card as first);
    //   2-C/2-D face down, matches; 2-C/2-E face down, no match; face up uncontrolled, matches / no match
    // flip(), finishing the previous attempt (on the next first flip):
    //   3-A matched pair removed; 3-B one or two unmatched cards turned down;
    //   3-B card now controlled by another player stays up; card already removed by someone else
    // players: one player; two or more players taking turns in sequence (Alice/Bob/Charlie example)


    it('TODO remove this example: parseFromFile on a missing file rejects', async function () {
        await assert.rejects(Board.parseFromFile('boards/no-such-file.txt'));
    });

    it('cover the parseFromFile: square size, all cards starts faceDown', async function() {
        const board = await Board.parseFromFile('boards/hearts.txt');
        assert.strictEqual(board.rows, 3);
        assert.strictEqual(board.columns, 3);
        assert.strictEqual(board.look('mohamed'), '3x3\n' + 'down\n'.repeat(9));
    });

    it('cover the parseFromFile: 1x1, all cards starts faceDown', async function() {
        const board = await Board.parseFromFile('boards/1x1.txt');
        assert.strictEqual(board.rows, 1);
        assert.strictEqual(board.columns, 1);
        assert.strictEqual(board.look('mohamed'), '1x1\n' + 'down\n');
    });

    it('cover the parseFromFile: non-square, all cards starts faceDown', async function() {
        const board = await Board.parseFromFile('boards/nonSquare.txt');
        assert.strictEqual(board.rows, 3);
        assert.strictEqual(board.columns, 2);
        assert.strictEqual(board.look('mohamed'), '3x2\n' + 'down\n'.repeat(6));
    });

    it('flip: 1-B, 2-C/2-D match, then 3-A removes the pair', async function() {
        const board = await Board.parseFromFile('boards/hearts.txt');
        assert.strictEqual(board.rows, 3);
        assert.strictEqual(board.columns, 3);
        assert.strictEqual(board.look('mohamed'), '3x3\n' + 'down\n'.repeat(9));
        assert.strictEqual(board.flip("mohamed", 0, 0), '3x3\n' + 'my ❤️\n' + 'down\n'.repeat(8));
        assert.strictEqual(board.flip("mohamed", 0, 2), '3x3\n' + 'my ❤️\n' + 'down\n' + 'my ❤️\n' + 'down\n'.repeat(6));
        assert.strictEqual(board.flip("mohamed", 1, 0), '3x3\n' + 'none\n' + 'down\n' + 'none\n' + 'my 💚\n' + 'down\n'.repeat(5));
    });

    it('flip: 1-B, 2-C/2-E no match, then 3-B turns both down', async function() {
        const board = await Board.parseFromFile('boards/hearts.txt');
        assert.strictEqual(board.rows, 3);
        assert.strictEqual(board.columns, 3);
        assert.strictEqual(board.look('mohamed'), '3x3\n' + 'down\n'.repeat(9));
        assert.strictEqual(board.flip("mohamed", 0, 0), '3x3\n' + 'my ❤️\n' + 'down\n'.repeat(8)); // will go from my to up since we lose control "no matching"
        assert.strictEqual(board.flip("mohamed", 0, 1), '3x3\n' + 'up ❤️\n' + 'up 💛\n' + 'down\n'.repeat(7));
        assert.strictEqual(board.flip("mohamed", 1, 0), '3x3\n' + 'down\n' + 'down\n' + 'down\n' + 'my 💚\n' + 'down\n'.repeat(5));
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
