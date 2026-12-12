import { clientsFor, EARMARK_ABI } from "./chain.js";
import { isLocal } from "./config.js";
import { driveIdOn, liveChains, type ChainDef } from "./chains.js";
import { getDrive, getMeta, insertPayment, markClosed, reconcileInstalments, setMeta } from "./db.js";
import { memoName } from "./format.js";
import { announceContribution } from "./bot.js";
import { maybeSettleBill, refundClosedBill } from "./billService.js";
import { maybeSettlePurchase, refundClosedPurchase } from "./shop.js";
import { emitDriveEvent } from "./webhooks.js";

const POLL_MS = 12_000;

/** Celo keeps the key it always had, so an upgrade resumes where it left off. */
export const lastBlockKey = (def: ChainDef) => (def.key === "celo" ? "last_block" : `last_block:${def.key}`);

// One watcher per live chain, each with its own last block, so a slow or failing endpoint on one
// chain never holds up payments on another.
export function startWatcher(startBlock?: bigint) {
  return liveChains().map((def) => watchChain(def, def.key === "celo" ? startBlock : undefined));
}

// Scans Contributed / DriveClosed logs from the last seen block and announces new ones in the drive's chat.
function watchChain(def: ChainDef, startBlock?: bigint) {
  const configured = def.startBlock ? BigInt(def.startBlock) : startBlock;
  const CHUNK = def.logChunk;
  const metaKey = lastBlockKey(def);
  const idOf = (local: bigint) => driveIdOn(def, local);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { pub: publicClient, earmark } = clientsFor(def);
      const head = await publicClient.getBlockNumber();
      const base = configured ?? (isLocal && def.key === "celo" ? 0n : head - 1n);
      let from = BigInt(await getMeta(metaKey) ?? (base - 1n < 0n ? -1n : base - 1n).toString()) + 1n;
      while (from <= head) {
        const to = from + CHUNK - 1n < head ? from + CHUNK - 1n : head;
        const contributed = await publicClient.getContractEvents({
          address: earmark,
          abi: EARMARK_ABI,
          eventName: "Contributed",
          fromBlock: from,
          toBlock: to,
        });
        for (const log of contributed) {
          const { id, payer, amount, memo } = log.args;
          if (id === undefined || payer === undefined || amount === undefined) continue;
          const driveId = idOf(id);
          const note = memo ?? "";
          const isNew = await insertPayment({
            tx_hash: log.transactionHash,
            drive_id: driveId,
            payer,
            amount: amount.toString(),
            memo: note,
            block: Number(log.blockNumber),
          });
          if (isNew) await reconcileInstalments(driveId);
          if (isNew && await getDrive(driveId)) {
            await announceContribution(driveId, memoName(note, payer), amount, log.transactionHash).catch(console.error);
          }
          if (isNew) void maybeSettleBill(driveId);
          if (isNew) void maybeSettlePurchase(driveId);
          if (isNew) {
            void emitDriveEvent(driveId, "drive.payment", { tx: log.transactionHash, payer, amount: amount.toString(), name: memoName(note, payer) })
              .catch((e) => console.error("webhook event:", (e as Error).message));
          }
        }
        const closed = await publicClient.getContractEvents({
          address: earmark,
          abi: EARMARK_ABI,
          eventName: "DriveClosed",
          fromBlock: from,
          toBlock: to,
        });
        for (const log of closed) {
          if (log.args.id === undefined) continue;
          const closedId = idOf(log.args.id);
          await markClosed(closedId);
          void emitDriveEvent(closedId, "drive.closed").catch((e) => console.error("webhook event:", (e as Error).message));
          void refundClosedBill(closedId);
          void refundClosedPurchase(closedId);
        }
        await setMeta(metaKey, to.toString());
        from = to + 1n;
      }
    } catch (e) {
      console.error(`watcher ${def.key}:`, (e as Error).message);
    } finally {
      running = false;
    }
  };
  void tick();
  return setInterval(tick, POLL_MS);
}
