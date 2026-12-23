import test from "node:test";
import assert from "node:assert/strict";
import { saleState, validateSaleGifts } from "../saleRules.js";
import { priceOrder } from "./pricing.js";

test("sale window turns off after the end time", () => {
  const sale = { enabled: true, startsAt: "2026-12-23T10:00:00.000Z", endsAt: "2026-12-24T10:00:00.000Z" };
  assert.equal(saleState(sale, Date.parse("2026-12-23T12:00:00.000Z")).active, true);
  assert.equal(saleState(sale, Date.parse("2026-12-24T10:00:00.000Z")).active, false);
  assert.equal(saleState({ ...sale, enabled: false }, Date.parse("2026-12-23T12:00:00.000Z")).active, false);
});

test("sale prices two liquids and a gift at 36", () => {
  const items = [
    { category: "liquids", brand: "HQD", price: 18, quantity: 1 },
    { category: "liquids", brand: "ELFLIQ", price: 18, quantity: 1 },
    { category: "liquids", brand: "VOZOL", price: 18, quantity: 1, gift: true },
  ];
  assert.equal(validateSaleGifts(items).ok, true);
  const priced = priceOrder(items, null, "", {}, [], [], true);
  assert.equal(priced.total, 36);
});

test("three liquids1 bottles cost 45 during the sale", () => {
  const priced = priceOrder([{ category: "liquids1", brand: "PUFFY LIQUID 7%", price: 20, quantity: 3 }], null, "", {}, [], [], true);
  assert.equal(priced.total, 45);
});

test("puffy 5 percent stays in the liquids gift deal", () => {
  const items = [
    { category: "liquids", brand: "PUFFY LIQUID 5%", price: 18, quantity: 2 },
    { category: "liquids", brand: "PUFFY LIQUID 5%", price: 18, quantity: 1, gift: true },
  ];
  assert.equal(validateSaleGifts(items).ok, true);
  assert.equal(priceOrder(items, null, "", {}, [], [], true).total, 36);
});

test("liquids1 cannot be taken as a gift", () => {
  const check = validateSaleGifts([
    { category: "liquids1", brand: "CHASER LUX 50MG", price: 20, quantity: 2 },
    { category: "liquids1", brand: "CHASER LUX 50MG", price: 20, quantity: 1, gift: true },
  ]);
  assert.equal(check.ok, false);
});

test("a gift without two paid liquids is rejected", () => {
  const check = validateSaleGifts([
    { category: "liquids", brand: "HQD", price: 18, quantity: 1 },
    { category: "liquids", brand: "ELFLIQ", price: 18, quantity: 1, gift: true },
  ]);
  assert.equal(check.ok, false);
});
