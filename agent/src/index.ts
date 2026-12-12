import { env } from "./config.js";
import { account } from "./chain.js";
import { startBot } from "./bot.js";
import { startServer } from "./server.js";
import { startWatcher } from "./watcher.js";
import { startHookDelivery } from "./webhooks.js";
import { startScheduler } from "./scheduler.js";
import { startX402Sweeper } from "./x402.js";
import { resumeCorridor } from "./corridorService.js";
import { startBillSweeper } from "./billService.js";
import { startShopSweeper } from "./shop.js";
import { startDirectScanner } from "./directService.js";
import { migrate } from "./db.js";
import { startAutopay } from "./autopay.js";
import { startSelfTopup } from "./selfTopup.js";
import { startStandingOrder } from "./standingOrder.js";
import { startOrders } from "./orders.js";
import { startRepeats } from "./recurring.js";
import { OPEN_BUSINESS_TAG } from "./round.js";
import { startRoundScheduler } from "./roundService.js";

console.log(
  `Earmark agent ${account.address} | earmark=${env.EARMARK_ADDRESS || "(not deployed)"} | tag=${env.ATTRIBUTION_TAG || "(none)"}`,
);
if (env.ATTRIBUTION_TAG !== OPEN_BUSINESS_TAG) {
  console.warn(
    `attribution tag is ${env.ATTRIBUTION_TAG || "(none)"}; a thrift round will not send until it is ${OPEN_BUSINESS_TAG}`,
  );
}

await migrate();

startServer();

if (env.EARMARK_ADDRESS) {
  startWatcher();
  startX402Sweeper();
  void resumeCorridor();
  startBillSweeper();
  startShopSweeper();
  startAutopay();
  startSelfTopup();
  startStandingOrder();
  startRepeats();
  startOrders();
  startHookDelivery();
} else {
  console.log("EARMARK_ADDRESS not set; chain watcher and x402 forwarding disabled");
}

if (startBot()) startScheduler();
else console.log("TELEGRAM_BOT_TOKEN not set; bot and instalment nudges disabled");

// After the bot registers its note callback. Counting a transfer does not need Telegram.
if (env.EARMARK_ADDRESS) startDirectScanner();

startRoundScheduler();
