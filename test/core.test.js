import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  selectedPages,
  quote,
  canTransition,
  entitled,
  passwordHash,
  passwordValid,
  signatureValid,
} from "../server/core.js";
test("page selection deduplicates ranges", () =>
  assert.equal(selectedPages("1-3,2,5", 5), 4));
test("invalid page selections", () => {
  for (const r of ["0", "2-1", "6", "1-x"])
    assert.throws(() => selectedPages(r, 5));
});
test("integer pricing and copies", () =>
  assert.deepEqual(
    quote({ range: "1-3", copies: 2, mode: "colour" }, 5, {
      bw: 200,
      colour: 1000,
    }),
    { pages: 6, amount: 6000 },
  ));
test("order lifecycle", () => {
  assert.equal(canTransition("Pending", "Accepted"), true);
  assert.equal(canTransition("Completed", "Printing"), false);
});
test("trial and expiry", () => {
  assert.equal(entitled({ page_limit: 10, used_pages: 8 }, 3), false);
  assert.equal(entitled({ page_limit: 10, used_pages: 8 }, 2), true);
  assert.equal(entitled({ expires_at: "2000-01-01" }, 1), false);
});
test("password hashing", async () => {
  const h = await passwordHash("a-long-password");
  assert.equal(await passwordValid("a-long-password", h), true);
  assert.equal(await passwordValid("wrong", h), false);
});
test("payment signatures", () => {
  const body = "payload",
    secret = "test-secret",
    sig = createHmac("sha256", secret).update(body).digest("hex");
  assert.equal(signatureValid(body, secret, sig), true);
  assert.equal(signatureValid("altered", secret, sig), false);
});

import { summarize } from "../server/core.js";
test("combined page and price limits are enforced across files", () => {
  const item = { pages: 25000, amount: 100000 };
  assert.deepEqual(summarize([item, item]), {
    pages: 50000,
    estimated: 200000,
  });
  assert.throws(() => summarize([item, item, item]));
  assert.throws(() => summarize([{ pages: 1, amount: 2147483647 }, item]));
});
test("pricing rejects invalid settings and handles blank selections", () => {
  assert.equal(selectedPages("  ", 5), 5);
  assert.throws(() => selectedPages("1".repeat(501), 5));
  const settings = { mode: "bw", copies: 1, range: "all" };
  for (const copies of [0, 1.5, 101])
    assert.throws(() => quote({ ...settings, copies }, 1, { bw: 1 }));
  assert.throws(() => quote({ ...settings, mode: "unknown" }, 1, { bw: 1 }));
  assert.throws(() => quote(settings, 1, { bw: -1 }));
  assert.equal(canTransition("constructor", "Completed"), false);
});
