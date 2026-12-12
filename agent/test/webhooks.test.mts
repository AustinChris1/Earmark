import assert from "node:assert/strict";
import { test } from "node:test";
import { driveIdOn } from "../src/chains.js";
import { dueDeliveries, getHook, hooksForDrive, migrate } from "../src/db.js";
import {
  addHook,
  BACKOFF,
  checkHookUrl,
  deliverDue,
  isPublicIp,
  transport,
  emitDriveEvent,
  hookMessage,
  isPublicIp,
  publicHook,
  removeHook,
  signBody,
  testHookMessage,
  unhookMessage,
  verifySignature,
} from "../src/webhooks.js";
import { badgeSvg } from "../src/hooksApi.js";

await migrate();

// A public address written as an IP, so no lookup is needed. Fetch is replaced below; nothing is sent.
const URL_A = "https://93.184.216.34/earmark";
const URL_B = "https://93.184.216.34/other";

test("Earmark only sends to the public internet", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700::1111", "172.32.0.1"]) assert.equal(isPublicIp(ip), true, ip);
});

test("a webhook URL must be https, public and carry no password", async () => {
  await assert.rejects(checkHookUrl("http://93.184.216.34/x"), /https/);
  await assert.rejects(checkHookUrl("https://127.0.0.1/x"), /private address/);
  await assert.rejects(checkHookUrl("https://169.254.169.254/latest/meta-data"), /private address/);
  await assert.rejects(checkHookUrl("https://user:pw@93.184.216.34/x"), /credentials/);
  await assert.rejects(checkHookUrl("not a url"), /full URL/);
  assert.equal(await checkHookUrl(URL_A), URL_A);
});

test("a signature verifies only for the exact body, the right secret and a recent time", () => {
  const body = JSON.stringify({ type: "drive.payment", drive: { id: 15 } });
  const header = signBody("whsec_test", body, 1_000_000);
  assert.equal(verifySignature("whsec_test", body, header, 300, 1_000_100), true);
  assert.equal(verifySignature("whsec_test", body.replace("15", "16"), header, 300, 1_000_100), false, "tampered body");
  assert.equal(verifySignature("whsec_other", body, header, 300, 1_000_100), false, "wrong secret");
  assert.equal(verifySignature("whsec_test", body, header, 300, 1_000_400), false, "too old");
  assert.match(header, /^t=1000000,v1=[0-9a-f]{64}$/);
});

test("an agent can watch every drive it opens; a wallet must name one drive", async () => {
  const drive = driveIdOn("base", 900);
  const all = await addHook("agent:7001", null, URL_A);
  assert.match(all.secret, /^whsec_/);
  assert.equal(all.drive, "all");
  assert.deepEqual(all.events, ["drive.payment", "drive.filled", "drive.closed"]);
  await assert.rejects(addHook("wallet:0xabc", null, URL_A), /Name the drive/);
  await assert.rejects(addHook("agent:7001", null, URL_A), /already/);
  await assert.rejects(addHook("agent:7001", drive, URL_B, ["drive.paid"]), /Events are/);
  const one = await addHook("agent:7001", drive, URL_B, "drive.closed");
  assert.deepEqual(one.events, ["drive.closed"]);
  const stored = await getHook(one.id);
  assert.ok(stored);
  assert.equal("secret" in publicHook(stored), false, "the secret is shown once, at creation");
  await assert.rejects(removeHook("agent:9999", one.id), /No such webhook/);
  await removeHook("agent:7001", one.id);
  await removeHook("agent:7001", all.id);
});

test("an owner may hold ten webhooks", async () => {
  const drive = driveIdOn("base", 901);
  const made = [];
  for (let i = 0; i < 10; i++) made.push(await addHook("agent:7002", drive, `${URL_A}/${i}`));
  await assert.rejects(addHook("agent:7002", drive, `${URL_A}/10`), /Up to 10/);
  for (const h of made) await removeHook("agent:7002", h.id);
});

test("a payment queues a signed delivery for each hook that wants it, and only then reads the drive", async () => {
  const drive = driveIdOn("base", 902); // Base is not live in tests, so the drive reads as empty without a network call
  await emitDriveEvent(drive, "drive.payment", { tx: "0x1", payer: "0x2", amount: "5", name: "Ada" }); // nobody listens: nothing queued
  const before = (await dueDeliveries(Math.floor(Date.now() / 1000) + 1, 500)).length;
  const pay = await addHook("wallet:0xfeed", drive, URL_A, "drive.payment");
  const closed = await addHook("wallet:0xfeed", drive, URL_B, "drive.closed");
  assert.equal((await hooksForDrive(drive, null)).length, 2);
  await emitDriveEvent(drive, "drive.payment", { tx: "0x1", payer: "0x2", amount: "5", name: "Ada" });
  const due = await dueDeliveries(Math.floor(Date.now() / 1000) + 1, 500);
  assert.equal(due.length, before + 1, "only the hook that asked for payments");
  const mine = due.find((d) => d.hook_id === pay.id)!;
  const body = JSON.parse(mine.body);
  assert.equal(body.type, "drive.payment");
  assert.equal(body.payment.name, "Ada");
  assert.equal(body.drive.chain, "base");
  assert.match(body.drive.page, /\/d\//);

  // Deliver: the first answer is a 500, so it is retried later; the receiver sees Earmark's signature.
  const real = transport.post;
  const seen: { url: string; headers: Record<string, string>; body: string }[] = [];
  const answer = 500;
  transport.post = async (url, headers, body) => {
    seen.push({ url, headers, body });
    return answer;
  };
  try {
    await deliverDue();
    const sent = seen.find((s) => s.body === mine.body)!;
    assert.ok(sent, "delivered to the hook's URL");
    assert.equal(sent.url, URL_A);
    assert.equal(sent.headers["earmark-event"], "drive.payment");
    assert.equal(verifySignature(pay.secret, sent.body, sent.headers["earmark-signature"]), true);
    const retry = (await dueDeliveries(Math.floor(Date.now() / 1000) + BACKOFF[0] + 1, 500)).find((d) => d.id === mine.id);
    assert.equal(retry?.attempts, 1, "a failed delivery waits and tries again");
    assert.equal((await getHook(pay.id))?.fails, 1);
  } finally {
    transport.post = real;
  }
  await removeHook("wallet:0xfeed", pay.id);
  await removeHook("wallet:0xfeed", closed.id);
});

test("the wallet signs a message that names the drive and the URL, and later the hook", () => {
  assert.equal(hookMessage(15, URL_A), `Earmark: send drive #15's events to ${URL_A}`);
  assert.equal(unhookMessage(15, "hk_abc"), "Earmark: stop sending drive #15's events to webhook hk_abc");
  assert.equal(testHookMessage(15, "hk_abc"), "Earmark: send a test event for drive #15 to webhook hk_abc");
});

test("the badge escapes the label and shows progress", () => {
  const svg = badgeSvg({ label: `Mum's <rent> & "bills"`, raised: 250, target: 1000, coin: "USDT", chain: "Celo", closed: false, theme: "dark" });
  assert.ok(svg.includes("Mum&#39;s &lt;rent&gt; &amp; &quot;bills&quot;"));
  assert.ok(svg.includes("250 of 1,000 USDT"));
  assert.ok(!svg.includes("<rent>"));
  assert.ok(badgeSvg({ label: "Done", raised: 10, target: 10, coin: "USDC", chain: "Base", closed: false, theme: "light" }).includes(">Full<"));
});

test("addresses that hide a private network are never public", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.0.1", "172.16.0.1", "100.64.0.1", "192.0.0.1", "198.18.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "64:ff9b::7f00:1", "2002:7f00:1::", "::127.0.0.1"]) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  for (const ip of ["93.184.216.34", "1.1.1.1", "2606:4700:4700::1111"]) assert.equal(isPublicIp(ip), true, ip);
});

test("the connection itself refuses a name that resolves to a private address", async () => {
  const r = await new Promise<{ e: Error | null }>((resolve) =>
    transport.lookup("localhost", { all: true }, (e) => resolve({ e: e as Error | null })),
  );
  assert.match(String(r.e?.message), /private address/);
});
