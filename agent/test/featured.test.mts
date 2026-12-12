import assert from "node:assert/strict";
import { test } from "node:test";
import { isThrowawayDrive, pickFeatured } from "../src/featured.js";

const dead = "0x000000000000000000000000000000000000dEaD";
const live = "0xd6dba363d1A45e2Bad96b94C1235F20D22A80216";

test("the closed wiring test is a throwaway", () => {
  assert.equal(isThrowawayDrive({ label: "x402 wiring test (throwaway)", destination: dead }), true);
});

test("reviewers are sent to an open drive, never /d/1", () => {
  const featured = pickFeatured([
    { id: 2, label: "Term 1 fees", destination: live, closed: false },
    { id: 1, label: "x402 wiring test (throwaway)", destination: dead, closed: true },
  ]);
  assert.ok(featured);
  assert.equal(featured.id, 2);
});

test("a two-letter label like os is not featured", () => {
  const featured = pickFeatured([
    { id: 1, label: "x402 wiring test (throwaway)", destination: dead, closed: true },
    { id: 2, label: "os", destination: live, closed: false },
  ]);
  assert.equal(featured, null);
});

test("a standing order's drive is never the featured drive", () => {
  const featured = pickFeatured([
    { id: 9, label: "Someone's naira, 2026-12-06", destination: live, closed: false },
    { id: 8, label: "Term 1 fees", destination: live, closed: false },
  ]);
  assert.equal(featured?.id, 8);
});

test("a drive we opened as a test is never the featured drive, but a contest is", () => {
  const featured = pickFeatured([
    { id: 45, label: "Agent test: OneSeat", destination: live, closed: false },
    { id: 32, label: "Testing app fee", destination: live, closed: false },
    { id: 44, label: "Contest prize pool", destination: live, closed: false },
  ]);
  assert.equal(featured?.id, 44);
});
