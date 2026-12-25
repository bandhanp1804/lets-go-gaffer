import test from "node:test";
import assert from "node:assert/strict";
import { movesFromParam, movesToParam, parsePrice, pendingSlot, pooledMaxPrice, requestFor, setIn, toggleOut } from "./whatif.ts";

test("clicking a player marks him for sale, and clicking again unmarks him", () => {
  let m = toggleOut([], 101);
  assert.deepEqual(m, [{ out: 101, in: null }]);
  m = toggleOut(m, 102);
  assert.equal(m.length, 2);
  m = toggleOut(m, 101);
  assert.deepEqual(m, [{ out: 102, in: null }]);
});

test("choosing and clearing the player to buy", () => {
  const m = setIn(toggleOut(toggleOut([], 101), 102), 102, 202);
  assert.deepEqual(m, [{ out: 101, in: null }, { out: 102, in: 202 }]);
  assert.deepEqual(setIn(m, 102, null)[1], { out: 102, in: null });
  assert.deepEqual(setIn(m, 999, 5), m, "an unknown sale changes nothing");
});

test("the next slot to fill is the first sale without a buy", () => {
  assert.equal(pendingSlot([]), null);
  assert.equal(pendingSlot([{ out: 1, in: 2 }]), null);
  assert.equal(pendingSlot([{ out: 1, in: 2 }, { out: 3, in: null }, { out: 4, in: null }]), 3);
});

test("only complete moves are sent, and nothing at all when there are none", () => {
  assert.equal(requestFor([{ out: 1, in: null }], 4, null), null);
  assert.deepEqual(requestFor([{ out: 1, in: 2 }, { out: 3, in: null }], 6, 2), { moves: [{ out: 1, in: 2 }], horizon: 6, free_transfers: 2 });
  assert.equal(requestFor([{ out: 1, in: 2 }], 4, null)?.free_transfers, null);
});

test("a plan survives the trip through an address", () => {
  const moves = [{ out: 101, in: 201 }, { out: 102, in: 202 }];
  assert.equal(movesToParam(moves), "101:201,102:202");
  assert.deepEqual(movesFromParam("101:201,102:202"), moves);
});

test("a hand-edited address cannot smuggle in anything but pairs of ids", () => {
  assert.deepEqual(movesFromParam(null), []);
  assert.deepEqual(movesFromParam(""), []);
  assert.deepEqual(movesFromParam("101:201,abc,1:2:3,0:5,5:0,-1:4,<script>:1,102:202"), [{ out: 101, in: 201 }, { out: 102, in: 202 }]);
  assert.deepEqual(movesFromParam("101:201,101:202"), [{ out: 101, in: 201 }], "a player is sold once");
  assert.equal(movesFromParam(Array.from({ length: 40 }, (_, i) => `${i + 1}:${i + 100}`).join(",")).length, 15);
});

test("prices", () => {
  assert.equal(parsePrice("£5.9m"), 5.9);
  assert.equal(parsePrice("£10.0m"), 10);
  assert.equal(parsePrice("5.9"), null);
  assert.equal(parsePrice(undefined), null);
});

test("pooledMaxPrice pools the money of every sale in the plan", () => {
  // Rudoni (1) sells for £5.3m and Tavernier (2) for £6.6m: £11.9m together, with £0.5m banked.
  const sells: Record<number, string> = { 1: "£5.3m", 2: "£6.6m", 3: "£4.5m" };
  const prices: Record<number, string> = { 10: "£7.0m", 11: "£6.0m", 12: "£12.9m" };
  const sell = (id: number) => sells[id];
  const price = (id: number) => prices[id];
  const cases: { name: string; moves: { out: number; in: number | null }[]; slot: number; bank?: string; want: number | null }[] = [
    { name: "one sale: the sale plus the bank", moves: [{ out: 1, in: null }], slot: 1, want: 5.8 },
    { name: "two sales, none chosen yet: both sales and the bank", moves: [{ out: 1, in: null }, { out: 2, in: null }], slot: 1, want: 12.4 },
    { name: "the second slot after a £7.0m pick: what is left", moves: [{ out: 1, in: 10 }, { out: 2, in: null }], slot: 2, want: 5.4 },
    { name: "changing a pick does not count that pick against itself", moves: [{ out: 1, in: 10 }, { out: 2, in: 11 }], slot: 1, want: 6.4 },
    { name: "three sales", moves: [{ out: 1, in: null }, { out: 2, in: 11 }, { out: 3, in: null }], slot: 3, want: 10.9 },
    { name: "an earlier pick that spent it all leaves nothing", moves: [{ out: 1, in: 12 }, { out: 2, in: null }], slot: 2, want: -0.5 },
    { name: "a sale price unknown", moves: [{ out: 9, in: null }], slot: 9, want: null },
    { name: "a bank unknown", moves: [{ out: 1, in: null }], slot: 1, bank: "n/a", want: null },
  ];
  for (const c of cases) assert.equal(pooledMaxPrice(c.moves, c.slot, sell, price, c.bank ?? "£0.5m"), c.want, c.name);
});
