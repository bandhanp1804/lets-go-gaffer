import assert from "node:assert/strict";
import { test } from "node:test";
import { currentMade, madeHeader, priceTenths, withRecord, type MadeStore, type MadeTransfer } from "./made.ts";

const t = (out: number, inn: number, paid = 0): MadeTransfer => ({ out, in: inn, outName: `P${out}`, inName: `P${inn}`, paid });

test("madeHeader writes the transfers in order, with the price paid when known", () => {
  const cases: [MadeTransfer[], string][] = [
    [[], ""],
    [[t(101, 201)], "101>201"],
    [[t(101, 201, 45), t(113, 206, 85)], "101>201@45,113>206@85"],
    // a chain stays two transfers: the server counts both against the free ones
    [[t(1, 2, 50), t(2, 3, 60)], "1>2@50,2>3@60"],
  ];
  for (const [moves, want] of cases) assert.equal(madeHeader(moves), want);
});

test("priceTenths reads the API's prices", () => {
  const cases: [string | undefined, number][] = [
    ["£8.5m", 85],
    ["£4.0m", 40],
    ["£15.8m", 158],
    ["", 0],
    [undefined, 0],
    ["n/a", 0],
  ];
  for (const [price, want] of cases) assert.equal(priceTenths(price), want, String(price));
});

test("currentMade keeps each team's transfers, for their gameweek only", () => {
  const store: MadeStore = { "42": { gameweek: 11, moves: [t(1, 2)] }, "7": { gameweek: 11, moves: [t(3, 4), t(5, 6)] } };
  const cases: [number | null, number | null, number][] = [
    [42, 11, 1],
    [7, 11, 2], // a second team's transfers are kept alongside the first's
    [42, null, 1], // gameweek not known yet: keep them
    [42, 12, 0], // the deadline has passed: FPL shows them now
    [99, 11, 0], // a team with none
    [null, 11, 0],
  ];
  for (const [team, gw, want] of cases) assert.equal(currentMade(store, team, gw).length, want, `${team} ${gw}`);
});

test("withRecord replaces one team's record and leaves the others", () => {
  const store: MadeStore = { "42": { gameweek: 11, moves: [t(1, 2)] }, "7": { gameweek: 11, moves: [t(3, 4)] } };
  assert.deepEqual(Object.keys(withRecord(store, 42, { gameweek: 11, moves: [t(1, 2), t(2, 5)] })).sort(), ["42", "7"]);
  assert.equal(withRecord(store, 42, { gameweek: 11, moves: [t(1, 2), t(2, 5)] })["42"]?.moves.length, 2);
  assert.deepEqual(Object.keys(withRecord(store, 42, null)), ["7"]);
  assert.deepEqual(Object.keys(withRecord(store, 42, { gameweek: 11, moves: [] })), ["7"]);
  assert.equal(store["42"]?.moves.length, 1, "the store given is not modified");
});
