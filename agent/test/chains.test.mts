import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chainByKey,
  chainOfDrive,
  driveIdOn,
  isCeloDrive,
  liveChain,
  liveChains,
  onchainId,
  requireCelo,
  SLOT,
  tokenOfDrive,
  tokenOn,
  txUrl,
} from "../src/chains.js";
import { driveCode, driveFromCode, parseDriveRef } from "../src/driveCode.js";
import { checkDriveRequest } from "../src/agentApi.js";
import { newChainKeyboard, newTokenKeyboard } from "../src/keyboards.js";
import { readDrive } from "../src/chain.js";
import * as webApi from "../../web/src/lib/api.js";

const dest = "0xd6dba363d1A45e2Bad96b94C1235F20D22A80216";
const BASE_ADDR = "0x1111111111111111111111111111111111111111";

/** Runs `fn` with the given contracts set, then puts the environment back. */
async function withContracts(addrs: Record<string, string>, fn: () => unknown | Promise<unknown>) {
  const before = Object.fromEntries(Object.keys(addrs).map((k) => [k, process.env[k]]));
  Object.assign(process.env, addrs);
  try {
    await fn();
  } finally {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test("Celo keeps every drive number it already had", () => {
  for (const id of [1, 15, 9806, SLOT - 1]) {
    assert.equal(chainOfDrive(id)?.key, "celo");
    assert.equal(onchainId(id), BigInt(id));
    assert.equal(driveIdOn("celo", id), id);
  }
});

test("each chain owns its own block of numbers, and they round-trip", () => {
  assert.equal(driveIdOn("base", 15), SLOT + 15);
  assert.equal(driveIdOn("arbitrum", 1), 2 * SLOT + 1);
  assert.equal(driveIdOn("polygon", 7), 3 * SLOT + 7);
  assert.equal(driveIdOn("optimism", 7), 4 * SLOT + 7);
  for (const key of ["base", "arbitrum", "polygon", "optimism"] as const) {
    for (const local of [1, 2, 1000, SLOT - 1]) {
      const id = driveIdOn(key, local);
      assert.equal(chainOfDrive(id)?.key, key);
      assert.equal(onchainId(id), BigInt(local));
    }
  }
  assert.equal(chainOfDrive(0), undefined);
  assert.equal(chainOfDrive(5 * SLOT + 1), undefined, "no chain owns slot 5 yet");
  assert.equal(chainByKey("optimism")?.name, "Optimism");
  assert.throws(() => driveIdOn("base", 0), /outside/);
  assert.throws(() => driveIdOn("base", SLOT), /outside/);
});

test("a drive code names the chain too, and old links still parse", () => {
  const baseDrive = driveIdOn("base", 15);
  const code = driveCode(baseDrive);
  assert.match(code, /^[1-9A-HJ-NP-Za-km-z]{6}$/);
  assert.equal(driveFromCode(code), baseDrive);
  assert.equal(parseDriveRef(`https://earmark.chat/d/${code}`), baseDrive);
  assert.notEqual(code, driveCode(15), "Celo's drive 15 and Base's drive 15 are different drives");
  assert.equal(parseDriveRef("#15"), 15);
});

test("the web numbers drives the same way", () => {
  assert.equal(webApi.SLOT, SLOT);
  assert.equal(webApi.driveIdOn({ slot: 1 }, 15), driveIdOn("base", 15));
  assert.equal(webApi.onchainIdOf(driveIdOn("polygon", 42)), 42n);
  assert.equal(webApi.onchainIdOf(15), 15n);
});

test("a chain is live only once its contract address is set, Celo first", async () => {
  await withContracts({ EARMARK_ADDRESS: "", EARMARK_ADDRESS_BASE: "" }, () => {
    assert.deepEqual(liveChains(), []);
    assert.equal(liveChain("base"), undefined);
  });
  await withContracts({ EARMARK_ADDRESS: "0x93316de31b4f891c56cf3b65a3f96aa6b04192ae", EARMARK_ADDRESS_BASE: BASE_ADDR }, () => {
    assert.deepEqual(liveChains().map((c) => c.key), ["celo", "base"]);
    assert.equal(liveChain("Base")?.earmark, BASE_ADDR);
    assert.equal(liveChain("arbitrum"), undefined);
  });
});

test("bills, swaps, x402 and standing orders refuse drives off Celo, in words", () => {
  assert.doesNotThrow(() => requireCelo(15, "A bill"));
  assert.throws(() => requireCelo(driveIdOn("base", 15), "A bill"), /A bill works on Celo drives only for now. This drive is on Base\./);
  assert.equal(isCeloDrive(15), true);
  assert.equal(isCeloDrive(driveIdOn("arbitrum", 3)), false);
});

test("coins are looked up on the drive's own chain", () => {
  const base = chainByKey("base")!;
  assert.equal(tokenOn(base, "usdc")?.address, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
  assert.equal(tokenOn(base, "cNGN"), undefined, "Celo's local coins are not on Base");
  assert.equal(tokenOfDrive(driveIdOn("base", 2), "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913")?.symbol, "USDC");
  assert.equal(tokenOfDrive(15, "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e")?.symbol, "USDT");
  assert.equal(tokenOfDrive(15, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"), undefined, "Base's USDC is not a Celo coin");
  assert.equal(txUrl(chainByKey("arbitrum"), "0xabc"), "https://arbiscan.io/tx/0xabc");
});

test("an agent can name a live chain, and only a live one", async () => {
  assert.equal(checkDriveRequest({ coin: "USDT", destination: dest, amount: "5", label: "Team dinner" }).chain.key, "celo");
  await withContracts({ EARMARK_ADDRESS: "0x93316de31b4f891c56cf3b65a3f96aa6b04192ae", EARMARK_ADDRESS_BASE: "" }, () => {
    assert.throws(() => checkDriveRequest({ chain: "base", coin: "USDC", destination: dest, amount: "5", label: "Team dinner" }), /live on celo/);
  });
  await withContracts({ EARMARK_ADDRESS: "0x93316de31b4f891c56cf3b65a3f96aa6b04192ae", EARMARK_ADDRESS_BASE: BASE_ADDR }, () => {
    const d = checkDriveRequest({ chain: "base", coin: "usdc", destination: dest, amount: "5", label: "Team dinner" });
    assert.equal(d.chain.key, "base");
    assert.equal(d.token.address, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
    assert.throws(() => checkDriveRequest({ chain: "base", coin: "USDT", destination: dest, amount: "5", label: "Team dinner" }), /on Base: USDC/);
  });
});

test("the bot offers each network with what it holds, and only that network's coins", () => {
  const chains = [chainByKey("celo")!, chainByKey("base")!, chainByKey("arbitrum")!];
  const labels = newChainKeyboard(chains).inline_keyboard.flat().map((b) => b.text);
  assert.deepEqual(labels, ["Celo · every coin, bills", "Base · USDC", "Arbitrum · USDC, USD₮", "Cancel"]);
  const baseCoins = newTokenKeyboard(false, chainByKey("base")).inline_keyboard.flat().map((b) => b.text);
  assert.deepEqual(baseCoins, ["USDC", "🛍 Airtime, data or a gift card", "Cancel"], "no bill button and no Celo coins off Celo, but Bitrefill purchases");
  const celoCoins = newTokenKeyboard(false, chainByKey("celo")).inline_keyboard.flat().map((b) => b.text);
  assert.ok(celoCoins.some((t) => t.includes("bill")), "Celo keeps the bill button");
});

test("a number no live chain owns reads as no drive, without touching a network", async () => {
  const d = await readDrive(BigInt(4 * SLOT + 1));
  assert.equal(d.destination, "0x0000000000000000000000000000000000000000");
  await withContracts({ EARMARK_ADDRESS_BASE: "" }, async () => {
    const b = await readDrive(BigInt(driveIdOn("base", 1)));
    assert.equal(b.destination, "0x0000000000000000000000000000000000000000");
  });
});
