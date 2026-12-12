import hre from "hardhat";
import { concat, formatEther, type Hex } from "viem";
import { toDataSuffix } from "@celo/attribution-tags";

/**
 * Deploys Earmark to the network named with --network, from the agent's key.
 *
 * On Celo the deploy carries the attribution tag and can pay gas in a stablecoin (AGENT_FEE_CURRENCY).
 * Elsewhere it is a plain deploy paid in that chain's own coin. It prints the lines to add to the
 * environment: the contract address and the block to start watching from.
 */
const EXPLORERS: Record<string, string> = {
  celo: "https://celoscan.io",
  base: "https://basescan.org",
  arbitrum: "https://arbiscan.io",
  polygon: "https://polygonscan.com",
  optimism: "https://optimistic.etherscan.io",
};

async function main() {
  const network = hre.network.name;
  const explorer = EXPLORERS[network];
  if (!explorer) throw new Error(`Earmark does not know the ${network} network. Add it to chains.ts first.`);
  const onCelo = network === "celo";
  const tag = process.env.ATTRIBUTION_TAG;
  if (onCelo && !tag) throw new Error("ATTRIBUTION_TAG missing; register on celobuilders.xyz first");
  const feeCurrency = onCelo ? process.env.AGENT_FEE_CURRENCY || undefined : undefined;

  const [wallet] = await hre.viem.getWalletClients();
  const publicClient = await hre.viem.getPublicClient();
  const balance = await publicClient.getBalance({ address: wallet.account.address });
  console.log(`deploying from ${wallet.account.address} on ${network}, balance ${formatEther(balance)}`);
  if (balance === 0n && !feeCurrency) throw new Error(`The deploying wallet has nothing on ${network} to pay gas with.`);

  const artifact = await hre.artifacts.readArtifact("Earmark");
  const data = onCelo ? concat([artifact.bytecode as Hex, toDataSuffix(tag!)]) : (artifact.bytecode as Hex);
  const hash = await wallet.sendTransaction({ data, ...(feeCurrency ? { feeCurrency } : {}) } as never);
  console.log(`deploy tx: ${explorer}/tx/${hash}`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const suffix = onCelo ? "" : `_${network.toUpperCase()}`;
  console.log(`\nAdd to the environment (Render and .env):`);
  console.log(`EARMARK_ADDRESS${suffix}=${receipt.contractAddress}`);
  console.log(`START_BLOCK${suffix}=${receipt.blockNumber}`);
  console.log(`\nverify: pnpm exec hardhat verify --network ${network} ${receipt.contractAddress}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
