import assert from "node:assert/strict";
import { test } from "node:test";
import { baseLabel, changeFromChat, duePeriod, labelFor, nextOpening, ordinal } from "../src/recurring.js";
import { getRepeat, insertDrive, insertRepeat, linkRepeatDrive, migrate, repeatForDrive, repeatsForChat, setRepeat } from "../src/db.js";

const at = (iso: string) => new Date(iso);

test("a repeat is due on its day, after its hour, once a month", () => {
  assert.equal(duePeriod(at("2027-01-05T08:00:00Z"), 5, 8, "2026-12"), "2027-01");
  assert.equal(duePeriod(at("2027-01-05T07:59:00Z"), 5, 8, "2026-12"), null, "before the hour");
  assert.equal(duePeriod(at("2027-01-04T23:00:00Z"), 5, 8, "2026-12"), null, "before the day");
  assert.equal(duePeriod(at("2027-01-20T03:00:00Z"), 5, 8, "2026-12"), "2027-01", "a missed day still opens later that month");
  assert.equal(duePeriod(at("2027-01-20T09:00:00Z"), 5, 8, "2027-01"), null, "never twice in a month");
});

test("set up on the 12th for the 5th, it first opens next month", () => {
  assert.equal(duePeriod(at("2026-12-12T10:00:00Z"), 5, 8, "2026-12"), null);
  assert.equal(nextOpening(at("2026-12-12T10:00:00Z"), 5, 8, "2026-12"), "5 Jan 2027");
  assert.equal(nextOpening(at("2026-12-12T10:00:00Z"), 28, 8, "2026-12"), "28 Jan 2027");
});

test("each month's drive is labelled with its month, never a month on a month", () => {
  assert.equal(labelFor("Rent, flat 4", "2027-01"), "Rent, flat 4 · Jan 2027");
  assert.equal(baseLabel("Rent, flat 4 · Jan 2027"), "Rent, flat 4");
  assert.equal(baseLabel("Rent, flat 4"), "Rent, flat 4");
  assert.ok(labelFor("x".repeat(100), "2027-01").length <= 80);
});

test("ordinals read as people say them", () => {
  assert.deepEqual([1, 2, 3, 5, 11, 12, 13, 21, 22, 28].map(ordinal), ["1st", "2nd", "3rd", "5th", "11th", "12th", "13th", "21st", "22nd", "28th"]);
});

test("any month's drive leads back to its repeat, and only its creator can change it", async () => {
  await migrate();
  await insertDrive({ id: 501, chat_id: "c1", label: "Service charge", token: "0x0", destination: "0x1", target: "100", deadline: 0, collector_tg: "7", collector_name: "Ada", created_tx: null });
  const id = await insertRepeat({ source_drive: 501, chat_id: "c1", label: "Service charge", day: 5, hour_utc: 8, created_by: "tg:7", last_period: "2026-12", last_drive: 501 });
  await linkRepeatDrive(id, 501);
  await linkRepeatDrive(id, 502);
  await setRepeat(id, { last_drive: 502, last_period: "2027-01" });

  assert.equal((await repeatForDrive(502))?.id, id);
  assert.equal((await repeatForDrive(501))?.id, id);
  assert.equal((await repeatsForChat("c1")).length, 1);

  await assert.rejects(changeFromChat(id, "8", "pause"), /Only whoever set it up/);
  assert.equal((await changeFromChat(id, "7", "pause")).paused, 1);
  assert.equal((await changeFromChat(id, "7", "resume")).paused, 0);
  await changeFromChat(id, "7", "stop");
  assert.ok((await getRepeat(id))?.stopped_at);
  assert.equal(await repeatForDrive(502), undefined, "a stopped repeat no longer claims its drives");
  await assert.rejects(changeFromChat(id, "7", "pause"), /already stopped/);
});
