/* Copyright (c) 2021-26 MIT 6.102/6.031 course staff, all rights reserved.
 * Reconstructed for self-study from the public ps4 handout.
 * Redistribution of original or derived work requires permission of course staff.
 */

import assert from 'node:assert';
import { Board } from '../src/board.ts';

/**
 * Build an expected board state string (the look()/flip() format).
 *
 * @param rows number of rows
 * @param columns number of columns
 * @param spots the non-`down` spots, keyed by "row,column", e.g. { '0,0': 'my ❤️', '1,2': 'none' }
 * @returns `ROWxCOLUMN\n` then one line per space, row-major; every space not in `spots` is `down`
 */
function boardState(rows: number, columns: number, spots: Record<string, string>): string {
    let result = `${rows}x${columns}\n`;
    for (let row = 0; row < rows; ++row) {
        for (let column = 0; column < columns; ++column) {
            result += (spots[`${row},${column}`] ?? 'down') + '\n';
        }
    }
    return result;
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

/**
 * @param promise any promise
 * @returns (a promise for) true iff `promise` is still pending after other work has had 1 ms to run
 */
async function isPending(promise: Promise<unknown>): Promise<boolean> {
    let settled = false;
    promise.then(() => { settled = true; }, () => { settled = true; });
    await timeout(1);
    return !settled;
}

/**
 * Make a map function whose results the test releases one card at a time.
 *
 * @param table replacement for each card; cards not in the table map to themselves
 * @returns f, to pass to map(); and release(card), which lets f(card) return and then gives other
 *          work 1 ms to run; release(card) requires that f(card) has been called and not yet released
 */
function controlledMap(table: Record<string, string>): {
    f: (card: string) => Promise<string>,
    release: (card: string) => Promise<void>,
} {
    const pending = new Map<string, () => void>();
    const f = async (card: string): Promise<string> => {
        const { promise, resolve } = Promise.withResolvers<void>();
        pending.set(card, resolve);
        await promise;
        return table[card] ?? card;
    };
    const release = async (card: string): Promise<void> => {
        const resolve = pending.get(card);
        assert(resolve !== undefined, `f(${card}) was not called`);
        pending.delete(card);
        resolve();
        await timeout(1);
    };
    return { f, release };
}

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
    //   invalid: file missing, bad header, zero size, fewer cards than ROWxCOLUMN, more cards,
    //            card containing a space or a tab, empty card line, last card not newline-terminated
    //   (rows/columns are checked as part of every valid parseFromFile test)
    //
    // look():
    //   spots present in the result: none, down, up CARD, my CARD
    //   looking player: has never played, controls cards, other player controls cards
    //
    // flip(), first card:
    //   1-A empty space; 1-B face down; 1-C face up and uncontrolled; 1-D controlled by another: waits, then gets the card / card removed while waiting (1-A)
    // flip(), second card:
    //   2-A empty space; 2-B controlled by another player, controlled by self (same card as first);
    //   2-C/2-D face down, matches; 2-C/2-E face down, no match; face up uncontrolled, matches
    // flip(), finishing the previous attempt (on the next first flip):
    //   3-A matched pair removed; 3-B one or two unmatched cards turned down;
    //   3-B card now controlled by another player stays up; card already removed by someone else
    // players: one player; two or more players taking turns in sequence (Alice/Bob/Charlie example)
    // concurrency (Problem 3): two waiters on one card; 2-B does not wait even while another player
    //   waits on that card; same player flips again while their first flip waits (rejects);
    //   look while someone waits (returns at once)
    //
    // watch():
    //   change that wakes it: card turned up (1-B, 2-C), removed (3-A), turned down (3-B),
    //     string changed by map
    //   no change, keeps waiting: 1-C (already up), failed flips (1-A, 2-A, 2-B), control given up
    //     without turning (2-E's first card), map that changes no string, look
    //   watchers: one, several
    //
    // map():
    //   f: changes some cards, identity, not one-to-one (two cards to one; A->B and B->C together)
    //   board: face-down, face-up, controlled, matched-pair-controlled, and empty spaces
    //   interleaving: look/flip during a slow f; two maps interleaving; card removed while f pending
    //
    // Board used by most flip tests, boards/hearts.txt:
    //   (0,0) ❤️  (0,1) 💛  (0,2) ❤️
    //   (1,0) 💚  (1,1) 💛  (1,2) 💚
    //   (2,0) 💜  (2,1) 💜  (2,2) 💜

    // ---------- parseFromFile ----------

    it('parseFromFile: missing file rejects', async function () {
        // covers invalid: file missing
        await assert.rejects(Board.parseFromFile('boards/no-such-file.txt'));
    });

    it('parseFromFile: bad header rejects', async function () {
        // covers invalid: header is "2by2" instead of ROWxCOLUMN
        await assert.rejects(Board.parseFromFile('test/boards/bad-header.txt'));
    });

    it('parseFromFile: zero size rejects', async function () {
        // covers invalid: 0x0 board, grammar needs at least one CARD line
        await assert.rejects(Board.parseFromFile('test/boards/zero-size.txt'));
    });

    it('parseFromFile: fewer cards than ROWxCOLUMN rejects', async function () {
        // covers invalid: 2x2 header, 3 cards
        await assert.rejects(Board.parseFromFile('test/boards/too-few.txt'));
    });

    it('parseFromFile: more cards than ROWxCOLUMN rejects', async function () {
        // covers invalid: 2x2 header, 5 cards
        await assert.rejects(Board.parseFromFile('test/boards/too-many.txt'));
    });

    it('parseFromFile: card containing a space rejects', async function () {
        // covers invalid: card line "A B"
        await assert.rejects(Board.parseFromFile('test/boards/space-in-card.txt'));
    });

    it('parseFromFile: card containing a tab rejects', async function () {
        // covers invalid: card line "A<tab>B"
        await assert.rejects(Board.parseFromFile('test/boards/tab-in-card.txt'));
    });

    it('parseFromFile: empty card line rejects', async function () {
        // covers invalid: empty line among the cards (right number of lines, one is empty)
        await assert.rejects(Board.parseFromFile('test/boards/empty-line.txt'));
    });

    it('parseFromFile: last card without final newline rejects', async function () {
        // covers invalid: last card not newline-terminated
        await assert.rejects(Board.parseFromFile('test/boards/no-final-newline.txt'));
    });

    it('parseFromFile: \\r\\n line endings, 2x2, repeated ASCII cards', async function () {
        // covers line endings \r\n; size square; cards ASCII, repeated
        const board = await Board.parseFromFile('test/boards/crlf.txt');
        assert.strictEqual(board.rows, 2);
        assert.strictEqual(board.columns, 2);
        assert.strictEqual(board.look('mohamed'), boardState(2, 2, {}));
        // \r must not end up inside a card: flipping (0,0) then (1,0) is a match of "A" with "A"
        assert.strictEqual(await board.flip('mohamed', 0, 0), boardState(2, 2, { '0,0': 'my A' }));
        assert.strictEqual(await board.flip('mohamed', 1, 0), boardState(2, 2, { '0,0': 'my A', '1,0': 'my A' }));
    });

    it('parseFromFile: 3x3 square emoji board, all cards start face down', async function () {
        // covers size square; cards emoji, repeated; line endings \n
        const board = await Board.parseFromFile('boards/hearts.txt');
        assert.strictEqual(board.rows, 3);
        assert.strictEqual(board.columns, 3);
        assert.strictEqual(board.look('mohamed'), boardState(3, 3, {}));
    });

    it('parseFromFile: 1x1 board, the card starts face down', async function () {
        // covers size 1x1; cards ASCII
        const board = await Board.parseFromFile('boards/1x1.txt');
        assert.strictEqual(board.rows, 1);
        assert.strictEqual(board.columns, 1);
        assert.strictEqual(board.look('mohamed'), boardState(1, 1, {}));
    });

    it('parseFromFile: 3x2 non-square board, all cards start face down', async function () {
        // covers size non-square; cards ASCII
        const board = await Board.parseFromFile('boards/nonSquare.txt');
        assert.strictEqual(board.rows, 3);
        assert.strictEqual(board.columns, 2);
        assert.strictEqual(board.look('mohamed'), boardState(3, 2, {}));
    });

    // ---------- flip: one player ----------

    it('flip: 1-B, 2-C/2-D match, then 3-A removes the pair', async function () {
        // covers 1-B; 2-C/2-D; 3-A; look spots none, down, my
        const board = await Board.parseFromFile('boards/hearts.txt');
        assert.strictEqual(await board.flip('mohamed', 0, 0), boardState(3, 3, { '0,0': 'my ❤️' }));
        assert.strictEqual(await board.flip('mohamed', 0, 2), boardState(3, 3, { '0,0': 'my ❤️', '0,2': 'my ❤️' }));
        assert.strictEqual(await board.flip('mohamed', 1, 0),
            boardState(3, 3, { '0,0': 'none', '0,2': 'none', '1,0': 'my 💚' }));
    });

    it('flip: 1-B, 2-C/2-E no match, then 3-B turns both down', async function () {
        // covers 1-B; 2-C/2-E; 3-B two cards turned down; look spot up
        const board = await Board.parseFromFile('boards/hearts.txt');
        assert.strictEqual(await board.flip('mohamed', 0, 0), boardState(3, 3, { '0,0': 'my ❤️' }));
        // 2-E: no match, gives up control of both, both stay face up
        assert.strictEqual(await board.flip('mohamed', 0, 1), boardState(3, 3, { '0,0': 'up ❤️', '0,1': 'up 💛' }));
        assert.strictEqual(await board.flip('mohamed', 1, 0), boardState(3, 3, { '1,0': 'my 💚' }));
    });

    it('flip: 1-A empty space as a first card fails, after 3-A still happened', async function () {
        // covers 1-A; 3-A happens before the new first card is checked
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('mohamed', 0, 0);
        await board.flip('mohamed', 0, 2);
        await assert.rejects(board.flip('mohamed', 0, 0));   // 3-A removes (0,0), then 1-A
        assert.strictEqual(board.look('mohamed'), boardState(3, 3, { '0,0': 'none', '0,2': 'none' }));
        // the player can keep playing
        assert.strictEqual(await board.flip('mohamed', 1, 0),
            boardState(3, 3, { '0,0': 'none', '0,2': 'none', '1,0': 'my 💚' }));
    });

    it('flip: 2-B second card is the player\'s own first card, fails and releases it', async function () {
        // covers 2-B controlled by self; 3-B one card turned down
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('mohamed', 0, 0);
        await assert.rejects(board.flip('mohamed', 0, 0));
        assert.strictEqual(board.look('mohamed'), boardState(3, 3, { '0,0': 'up ❤️' }));
        assert.strictEqual(await board.flip('mohamed', 1, 0), boardState(3, 3, { '1,0': 'my 💚' }));
    });

    // ---------- flip: several players taking turns ----------

    it('flip: two players see the same card as my and up', async function () {
        // covers look: looking player controls cards, other player controls cards, never played
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        assert.strictEqual(board.look('alice'), boardState(3, 3, { '0,0': 'my ❤️' }));
        assert.strictEqual(board.look('bob'), boardState(3, 3, { '0,0': 'up ❤️' }));
    });

    it('flip: 1-C face up uncontrolled card can be taken as a first card', async function () {
        // covers 1-C
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        await board.flip('alice', 0, 1);                           // 2-E: both up, uncontrolled
        assert.strictEqual(await board.flip('bob', 0, 0), boardState(3, 3, { '0,0': 'my ❤️', '0,1': 'up 💛' }));
    });

    it('flip: 1-D waits until the card is released, then takes it; others keep playing', async function () {
        // covers 1-D waiting, then 1-C after release (2-E); another player is not blocked meanwhile
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        let bobDone = false;
        const bobFlip = board.flip('bob', 0, 0).then(result => { bobDone = true; return result; });
        await timeout(1);
        assert(!bobDone, 'bob must still be waiting');
        assert.strictEqual(board.look('bob'), boardState(3, 3, { '0,0': 'up ❤️' }));
        assert.strictEqual(await board.flip('charlie', 1, 1), boardState(3, 3, { '0,0': 'up ❤️', '1,1': 'my 💛' }));
        await board.flip('alice', 2, 2);                           // 2-E releases (0,0)
        assert.strictEqual(await bobFlip, boardState(3, 3, { '0,0': 'my ❤️', '1,1': 'up 💛', '2,2': 'up 💜' }));
    });

    it('flip: 1-D waiting flip fails with 1-A when the card is removed', async function () {
        // covers 1-D waiting, then 3-A removes the card
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        await board.flip('alice', 0, 2);                           // 2-D: alice keeps both hearts
        const bobFlip = board.flip('bob', 0, 0);                  // waits
        await timeout(1);
        await board.flip('alice', 1, 0);                           // 3-A removes the hearts
        await assert.rejects(bobFlip);
        assert.strictEqual(board.look('bob'), boardState(3, 3, { '0,0': 'none', '0,2': 'none', '1,0': 'up 💚' }));
    });

    it('flip: 2-A second card on an empty space fails and releases the first card', async function () {
        // covers 2-A
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        await board.flip('alice', 0, 2);
        await board.flip('alice', 1, 0);                           // 3-A removes the hearts
        await board.flip('bob', 1, 1);
        await assert.rejects(board.flip('bob', 0, 0));
        assert.strictEqual(board.look('bob'),
            boardState(3, 3, { '0,0': 'none', '0,2': 'none', '1,0': 'up 💚', '1,1': 'up 💛' }));
        // the released card is free: another player can take it (1-C)
        assert.strictEqual(await board.flip('charlie', 1, 1),
            boardState(3, 3, { '0,0': 'none', '0,2': 'none', '1,0': 'up 💚', '1,1': 'my 💛' }));
    });

    it('flip: 2-B second card controlled by another player fails and releases the first card', async function () {
        // covers 2-B controlled by another player
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        await board.flip('bob', 0, 1);
        await assert.rejects(board.flip('bob', 0, 0));
        assert.strictEqual(board.look('bob'), boardState(3, 3, { '0,0': 'up ❤️', '0,1': 'up 💛' }));
        assert.strictEqual(board.look('alice'), boardState(3, 3, { '0,0': 'my ❤️', '0,1': 'up 💛' }));
    });

    it('flip: 2-D on a face-up uncontrolled second card', async function () {
        // covers second card face up uncontrolled, matches
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 2);
        await board.flip('alice', 1, 0);                           // 2-E: ❤️ and 💚 up, uncontrolled
        await board.flip('bob', 0, 0);
        assert.strictEqual(await board.flip('bob', 0, 2),
            boardState(3, 3, { '0,0': 'my ❤️', '0,2': 'my ❤️', '1,0': 'up 💚' }));
    });

    it('flip: 3-B a previous card now controlled by another player stays up', async function () {
        // covers 3-B card now controlled by another player
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        await board.flip('alice', 0, 1);                           // 2-E
        await board.flip('bob', 0, 0);                             // 1-C: bob takes ❤️
        await board.flip('alice', 2, 0);                           // 3-B: ❤️ stays up, 💛 turns down
        assert.strictEqual(board.look('alice'), boardState(3, 3, { '0,0': 'up ❤️', '2,0': 'my 💜' }));
    });

    it('flip: 3-B a previous card removed by another player is skipped', async function () {
        // covers 3-B card already removed by someone else
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        await board.flip('alice', 1, 0);                           // 2-E: ❤️ 💚 up
        await board.flip('bob', 0, 0);
        await board.flip('bob', 0, 2);                             // 1-C + 2-D
        await board.flip('bob', 2, 0);                             // 3-A removes the hearts
        await board.flip('alice', 1, 1);                           // 3-B: (0,0) gone, (1,0) turns down
        assert.strictEqual(board.look('alice'),
            boardState(3, 3, { '0,0': 'none', '0,2': 'none', '1,1': 'my 💛', '2,0': 'up 💜' }));
    });

    it('flip: handout example with Alice, Bob and Charlie, with waiting', async function () {
        // covers players: three players; 1-B, 1-D (two waiters), 2-E, 1-C, 3-B, 2-D, 3-A, 1-A after waiting
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);                           // 1-B
        const bobFlip = board.flip('bob', 0, 0);                  // 1-D: waits
        const charlieFlip = board.flip('charlie', 0, 0);          // 1-D: waits
        await timeout(1);
        await board.flip('alice', 2, 2);                           // 2-E: releases the red heart
        await timeout(1);
        // exactly one of bob/charlie takes it (1-C); the handout allows either
        const bobWon = board.look('bob').startsWith('3x3\nmy ❤️');
        const [winner, loser] = bobWon ? ['bob', 'charlie'] : ['charlie', 'bob'];
        const [winnerFlip, loserFlip] = bobWon ? [bobFlip, charlieFlip] : [charlieFlip, bobFlip];
        assert.strictEqual(await winnerFlip, boardState(3, 3, { '0,0': 'my ❤️', '2,2': 'up 💜' }));
        assert.strictEqual(board.look(loser), boardState(3, 3, { '0,0': 'up ❤️', '2,2': 'up 💜' }));  // still waiting
        await board.flip('alice', 1, 1);                           // 3-B: ❤️ stays up, 💜 turns down
        assert.strictEqual(board.look('alice'), boardState(3, 3, { '0,0': 'up ❤️', '1,1': 'my 💛' }));
        await board.flip(winner, 0, 2);                            // 2-D: match
        await board.flip(winner, 1, 0);                            // 3-A: hearts removed, loser wakes up
        await assert.rejects(loserFlip);                           // 1-A: gone
        assert.strictEqual(board.look(loser),
            boardState(3, 3, { '0,0': 'none', '0,2': 'none', '1,0': 'up 💚', '1,1': 'up 💛' }));
    });

    it('flip: 2-B fails at once even while another player waits on that card', async function () {
        // covers concurrency: 2-B does not wait while another player waits on the same card
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        const bobFlip = board.flip('bob', 0, 0);                  // 1-D: waits
        await board.flip('charlie', 1, 1);
        await assert.rejects(board.flip('charlie', 0, 0));        // 2-B: fails without waiting
        assert(await isPending(bobFlip), 'bob must still be waiting');
        await board.flip('alice', 2, 2);                           // 2-E releases (0,0)
        assert.strictEqual(await bobFlip, boardState(3, 3, { '0,0': 'my ❤️', '1,1': 'up 💛', '2,2': 'up 💜' }));
    });

    it('flip: a waiting player gets the card when its holder\'s second flip fails (2-B)', async function () {
        // covers concurrency: 1-D waiting ends when the first card is given up by a failed second flip
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        const bobFlip = board.flip('bob', 0, 0);                  // 1-D: waits
        await board.flip('charlie', 1, 1);
        await assert.rejects(board.flip('alice', 1, 1));          // 2-B: alice gives up (0,0)
        assert.strictEqual(await bobFlip, boardState(3, 3, { '0,0': 'my ❤️', '1,1': 'up 💛' }));
    });

    it('flip: a second flip by a player whose first flip is waiting rejects, nothing changes', async function () {
        // covers concurrency: same player flips again while their first flip waits
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        const bobFlip = board.flip('bob', 0, 0);                  // 1-D: waits
        await timeout(1);
        await assert.rejects(board.flip('bob', 1, 1));
        assert.strictEqual(board.look('bob'), boardState(3, 3, { '0,0': 'up ❤️' }));
        await board.flip('alice', 2, 2);                           // 2-E releases (0,0)
        assert.strictEqual(await bobFlip, boardState(3, 3, { '0,0': 'my ❤️', '2,2': 'up 💜' }));
    });

    // ---------- watch ----------

    it('watch: wakes when a face-down card turns up, first (1-B) and second (2-C) card', async function () {
        // covers watch change: 1-B, 2-C; watchers: one
        const board = await Board.parseFromFile('boards/hearts.txt');
        const first = board.watch();
        assert(await isPending(first));
        await board.flip('alice', 0, 0);
        assert(!await isPending(first), 'watch must wake on 1-B');
        const second = board.watch();
        await board.flip('alice', 0, 1);
        assert(!await isPending(second), 'watch must wake on 2-C');
    });

    it('watch: wakes when a matched pair is removed (3-A), even if the new first card fails (1-A)', async function () {
        // covers watch change: 3-A
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        await board.flip('alice', 0, 2);                           // 2-D
        const watching = board.watch();
        await assert.rejects(board.flip('alice', 0, 0));          // 3-A removes the pair, then 1-A
        assert(!await isPending(watching), 'watch must wake on 3-A');
    });

    it('watch: wakes when cards turn face down (3-B), even if the new first card was already up', async function () {
        // covers watch change: 3-B; no change from 1-C itself
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('bob', 1, 0);
        await board.flip('bob', 2, 0);                             // 2-E: 💚 💜 up, uncontrolled
        await board.flip('alice', 0, 0);
        await board.flip('alice', 0, 1);                           // 2-E: ❤️ 💛 up, uncontrolled
        const watching = board.watch();
        await board.flip('alice', 1, 0);                           // 3-B turns ❤️ 💛 down; 1-C on 💚
        assert(!await isPending(watching), 'watch must wake on 3-B');
    });

    it('watch: wakes when map changes a card, and all watchers wake', async function () {
        // covers watch change: map changes a string; watchers: several
        const board = await Board.parseFromFile('boards/hearts.txt');
        const watchers = [board.watch(), board.watch(), board.watch()];
        await board.map(async card => card === '💜' ? '🍇' : card);
        for (const watching of watchers) {
            assert(!await isPending(watching), 'every watcher must wake');
        }
    });

    it('watch: keeps waiting on 1-C, failed flips, control-only changes, identity map, and look', async function () {
        // covers watch no change: 1-C, 1-A, 2-A, 2-B, control given up without turning, map with no
        // change, look
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        await board.flip('alice', 0, 2);                           // 2-D
        await board.flip('alice', 1, 0);                           // 3-A, 1-B: alice holds 💚
        await board.flip('bob', 2, 0);
        await board.flip('bob', 1, 1);                             // 2-E: 💜 💛 up, uncontrolled
        const watching = board.watch();
        await board.flip('charlie', 2, 0);                         // 1-C: already face up
        await assert.rejects(board.flip('dave', 0, 0));           // 1-A
        await assert.rejects(board.flip('alice', 0, 2));          // 2-A: alice gives up 💚, stays up
        await assert.rejects(board.flip('charlie', 2, 0));        // 2-B on own card: gives it up
        await board.map(async card => card);                       // no string changes
        board.look('alice');
        assert(await isPending(watching), 'nothing that counts as a change happened');
    });

    // ---------- map ----------

    it('map: replaces every card; face up/down, control, and empty spaces are unchanged', async function () {
        // covers f changes some cards; board with face-down, face-up, controlled, and empty spaces
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        await board.flip('alice', 0, 2);                           // 2-D
        await board.flip('alice', 1, 0);                           // 3-A, alice holds 💚
        await board.flip('bob', 2, 0);
        await board.flip('bob', 1, 1);                             // 2-E: 💜 💛 up, uncontrolled
        const table: Record<string, string> = { '💚': 'G', '💛': 'Y', '💜': 'P' };
        await board.map(async card => table[card] ?? card);
        assert.strictEqual(board.look('alice'),
            boardState(3, 3, { '0,0': 'none', '0,2': 'none', '1,0': 'my G', '1,1': 'up Y', '2,0': 'up P' }));
        // face-down cards were replaced too: (1,2) was 💚, so it now matches alice's G
        assert.strictEqual(await board.flip('alice', 1, 2),
            boardState(3, 3, { '0,0': 'none', '0,2': 'none', '1,0': 'my G', '1,1': 'up Y', '1,2': 'my G', '2,0': 'up P' }));
    });

    it('map: a matched pair a player controls stays a matched pair', async function () {
        // covers board with a matched pair under a player's control
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        await board.flip('alice', 0, 2);                           // 2-D
        await board.map(async card => card === '❤️' ? 'H' : card);
        assert.strictEqual(board.look('alice'), boardState(3, 3, { '0,0': 'my H', '0,2': 'my H' }));
        await board.flip('alice', 1, 0);                           // 3-A still removes them
        assert.strictEqual(board.look('alice'), boardState(3, 3, { '0,0': 'none', '0,2': 'none', '1,0': 'my 💚' }));
    });

    it('map: f not one-to-one, two different cards become the same card and match', async function () {
        // covers f not one-to-one (two cards to one)
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.map(async card => card === '💛' ? '💚' : card);
        await board.flip('alice', 0, 1);                           // was 💛
        assert.strictEqual(await board.flip('alice', 1, 0),       // 💚
            boardState(3, 3, { '0,1': 'my 💚', '1,0': 'my 💚' }));
    });

    it('map: chained replacements A->B and B->C apply once per card, in any order', async function () {
        // covers f not one-to-one with chains; results arriving in a different order than the cards
        const board = await Board.parseFromFile('boards/hearts.txt');
        const { f, release } = controlledMap({ '❤️': '💛', '💛': '💜', '💜': '⭐' });
        const mapping = board.map(f);
        await release('💛');                                       // original 💛 cards become 💜
        await release('💜');                                       // original 💜 become ⭐, not the new ones
        await release('❤️');                                       // original ❤️ become 💛
        await release('💚');
        await mapping;
        await board.flip('alice', 0, 0);                           // was ❤️
        await board.flip('alice', 0, 1);                           // was 💛
        await board.flip('bob', 2, 0);                             // was 💜
        assert.strictEqual(board.look('bob'),
            boardState(3, 3, { '0,0': 'up 💛', '0,1': 'up 💜', '2,0': 'my ⭐' }));
    });

    it('map: other operations run while f is pending, and matching cards still match', async function () {
        // covers interleaving: look/flip during a slow f; pairwise consistency
        const board = await Board.parseFromFile('boards/hearts.txt');
        const { f, release } = controlledMap({ '❤️': 'H', '💛': 'Y' });
        const mapping = board.map(f);
        assert(await isPending(mapping));
        assert.strictEqual(await board.flip('alice', 0, 0), boardState(3, 3, { '0,0': 'my ❤️' }));
        await release('❤️');                                       // both hearts become H at once
        assert.strictEqual(board.look('alice'), boardState(3, 3, { '0,0': 'my H' }));
        assert.strictEqual(await board.flip('alice', 0, 2),       // still a match
            boardState(3, 3, { '0,0': 'my H', '0,2': 'my H' }));
        assert(await isPending(mapping));
        await release('💛');
        await release('💚');
        await release('💜');
        await mapping;
        assert.strictEqual(board.look('alice'), boardState(3, 3, { '0,0': 'my H', '0,2': 'my H' }));
    });

    it('map: two interleaving maps, the first result to arrive wins', async function () {
        // covers interleaving: two maps
        const board = await Board.parseFromFile('boards/hearts.txt');
        const first = controlledMap({ '❤️': 'A' });
        const second = controlledMap({ '❤️': 'B' });
        const firstMapping = board.map(first.f);
        const secondMapping = board.map(second.f);
        await second.release('❤️');                                // hearts become B
        await first.release('❤️');                                 // no ❤️ left: nothing to replace
        for (const card of ['💛', '💚', '💜']) {
            await first.release(card);
            await second.release(card);
        }
        await Promise.all([firstMapping, secondMapping]);
        await board.flip('alice', 0, 0);
        assert.strictEqual(await board.flip('alice', 0, 2), boardState(3, 3, { '0,0': 'my B', '0,2': 'my B' }));
    });

    it('map: a card removed while f is pending stays removed', async function () {
        // covers interleaving: card removed (3-A) while f pending
        const board = await Board.parseFromFile('boards/hearts.txt');
        await board.flip('alice', 0, 0);
        await board.flip('alice', 0, 2);                           // 2-D
        const { f, release } = controlledMap({ '❤️': 'H', '💚': 'G' });
        const mapping = board.map(f);
        await board.flip('alice', 1, 0);                           // 3-A removes the hearts; holds 💚
        for (const card of ['❤️', '💛', '💚', '💜']) {
            await release(card);
        }
        await mapping;
        assert.strictEqual(board.look('alice'), boardState(3, 3, { '0,0': 'none', '0,2': 'none', '1,0': 'my G' }));
    });

    it('map: rejects if f rejects', async function () {
        // covers f fails
        const board = await Board.parseFromFile('boards/hearts.txt');
        await assert.rejects(board.map(async () => { throw new Error('lookup failed'); }));
        assert.strictEqual(board.look('alice'), boardState(3, 3, {}));
    });
});
