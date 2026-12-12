import hre from "hardhat";
import { parseUnits } from "viem";

/**
 * For end to end tests against a local node standing in for another chain: deploys Earmark and a
 * 6-decimal dollar, and gives the first account some. Prints the two addresses.
 */
async function main() {
  const [me] = await hre.viem.getWalletClients();
  const token = await hre.viem.deployContract("MockERC20", ["Mock USDC", "USDC", 6]);
  const earmark = await hre.viem.deployContract("Earmark", []);
  await token.write.mint([me.account.address, parseUnits("1000", 6)]);
  console.log(`EARMARK=${earmark.address}`);
  console.log(`TOKEN=${token.address}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
