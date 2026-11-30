import "./setup-env.mts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeAbiParameters, encodeEventTopics, parseAbiItem, type Address, type Hex, type Log } from "viem";
import { deliveredTo } from "../src/textile.js";

const TRANSFER = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const CNGN = "0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f" as Address;
const USDT = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e" as Address;
const AGENT = "0x178977E82c4Df50D5a7465F4495170DFF9275363" as Address;
const MAKER = "0x00000000000000000000000000000000000000aa" as Address;

const transfer = (token: Address, from: Address, to: Address, value: bigint) =>
  ({
    address: token,
    topics: encodeEventTopics({ abi: [TRANSFER], eventName: "Transfer", args: { from, to } }),
    data: encodeAbiParameters([{ type: "uint256" }], [value]) as Hex,
  }) as unknown as Log;

// Drive #10's swap, as it landed: USDT out to the maker and its fee, 2,000 cNGN in to the agent.
test("the coin a swap delivered is read from its receipt", () => {
  const logs = [
    transfer(USDT, AGENT, MAKER, 1_463_740n),
    transfer(USDT, AGENT, "0x00000000000000000000000000000000000000bb", 146n),
    transfer(CNGN, MAKER, AGENT, 2_000_000_000n),
  ];
  assert.equal(deliveredTo({ logs } as never, CNGN, AGENT), 2_000_000_000n);
  assert.equal(deliveredTo({ logs } as never, CNGN, MAKER), 0n);
});

// 2 Nov: the first USA₮ swap approved the spender, then its gas estimate hit a node that had not
// seen the approval and reverted with TRANSFER_FROM_FAILED. That is retried; a real refusal is not.
test("a swap simulation that only lags the approval is retried", async () => {
  const { staleSimulation } = await import("../src/textile.js");
  assert.ok(staleSimulation("Execution reverted with reason: TRANSFER_FROM_FAILED. Request Arguments: ..."));
  assert.ok(staleSimulation("ERC20: insufficient allowance"));
  assert.ok(!staleSimulation("execution reverted: quote expired"));
  assert.ok(!staleSimulation("nonce too low"));
});

// wBRL reverts when the attribution suffix rides on a transfer, so its payouts and refunds go untagged.
test("only wBRL transfers are sent without the attribution suffix", async () => {
  const { rejectsSuffix } = await import("../src/chain.js");
  assert.equal(rejectsSuffix("0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0"), true);
  assert.equal(rejectsSuffix("0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e"), false);
});

// 30 Nov: USD₮>USA₮ ran dry and the preview answered no_quote with no amounts, which crashed as
// "Cannot convert undefined to a BigInt" instead of saying there was no price.
test("a preview with no quote says so instead of crashing", async () => {
  const { preview } = await import("../src/textile.js");
  const real = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ data: { status: "no_quote", reason: "no_valid_quote", availableBuyAmount: "439644" } }), { status: 200 })) as typeof fetch;
  try {
    await assert.rejects(
      preview("0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", "0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771", { buyAmount: 1_000_000n }),
      /no price for that swap/,
    );
  } finally {
    globalThis.fetch = real;
  }
});
