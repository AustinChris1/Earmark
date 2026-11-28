# Earmark

[![CI](https://github.com/AustinChris1/Earmark/actions/workflows/ci.yml/badge.svg)](https://github.com/AustinChris1/Earmark/actions/workflows/ci.yml)

**A group chat collects money for one bill, and the money can only go to the wallet the group locked in.**

Live on Celo mainnet. The destination can be a wallet, or a bill with no wallet at all: a phone top-up or a meter, which the agent pays itself. Everyone chips in whatever currency they hold, and an AI agent can settle a share over x402.

## In one minute

A family is paying a child's school fees. Today someone collects everyone's share into their own account and promises to pay the school. Sometimes they do. Sometimes the money is needed for something urgent first, or the person stops answering. The transfer worked; the bill is still unpaid.

Earmark is a Telegram bot you add to that family group.

1. One person types what the bill is, how much, and the school's wallet address. The address is locked. It cannot be changed afterwards, not by them, not by us.
2. Everyone gets a link and pays their share from their own wallet.
3. Each payment goes **straight from the payer to the school** in a single transaction. Earmark never holds it.
4. The bot keeps score in the chat: who has paid, who has not, and it nudges the ones who have not.

If the school does not have a wallet, Earmark cannot pay it. It pays wallet addresses only, and it says so.

**Bills Earmark pays itself.** For Nigerian electricity and airtime, and for phone top-ups in 140+ countries (Claro, Movistar and Personal in Argentina; Claro, TIM and Vivo in Brazil), there is no wallet to lock, so Earmark pays the provider. The group collects into Earmark's wallet, and when the drive is full the agent pays the bill through [AbaPay](https://agents.abapays.com) over x402 and posts the meter token or receipt in the chat. Unused headroom goes back to the people who paid, and if the bill cannot be paid, everyone gets their share back. This is the one kind of drive where Earmark holds the money, and only until the bill is paid.

**Pay in your own money.** A relative in Buenos Aires, São Paulo or Bogotá pays in Argentine pesos (wARS), reais (wBRL) or Colombian pesos (wCOP), someone in Lagos in naira (cNGN), someone holding rupiah in IDRX, anyone else in USD₮, USDC or USA₮. Earmark swaps it on [Textile FX](https://textilecredit.com) into the coin the drive collects, and returns whatever the swap did not use. No Argentine pesos on chain yet? The pay page links straight into [Ripio](https://ramp.ripio.com) to buy them.

The name: to earmark money is to set it aside for one purpose. The word comes from a notch cut into an animal's ear, which cannot be undone. The logo is that notch.

## Try it in two minutes

1. Open [@Earmarked_bot](https://t.me/Earmarked_bot) in Telegram, or add it to a group, and send `/menu`. Everything is buttons; no commands to remember.
2. Tap **➕ New drive**, pick a coin, reply with the amount and the wallet it pays. Or tap **⚡ Pay a Nigerian Bill** (electricity or airtime: provider, number, amount), or **🌍 Airtime abroad** (country, network, number, top-up). Anything Earmark cannot pay itself goes to a drive locked to a trusted person's wallet, with a Ripio link for them to cash out.
3. Tap **➗ Split evenly**, then **Pay my share**. The pay page works in MetaMask, Rabby, Valora or MiniPay's built-in wallet, and offers pesos, reais, naira or dollars where the drive can swap them.
4. Tap **Who has paid**. Open the Celoscan link on any payment: **To** is the locked wallet, never the Earmark contract.

No Telegram? All of it, bill drives included, works from the browser at <https://earmark.chat/app> with your own wallet. Typed shortcuts still work in the bot (`/new 2 USDT 0xYourWallet September rent`, `/bill mtn 08031234567 500`).

## What is live

| Piece | Where |
|---|---|
| Agents at Work | [Best Stablecoin Adoption](https://x.com/celo/status/2103473354309337550), September 2026 |
| Open Rails | [1st place, USA₮ with x402](https://x.com/celo/status/2121241718356140237), $750, November 2026 |
| Contract | [`0x93316de31b4f891c56cf3b65a3f96aa6b04192ae`](https://celoscan.io/address/0x93316de31b4f891c56cf3b65a3f96aa6b04192ae) on Celo mainnet |
| Source | [Verified on Sourcify](https://repo.sourcify.dev/42220/0x93316DE31b4f891C56cf3b65A3f96AA6b04192Ae), exact match of the deployed bytecode |
| Agent identity | [ERC-8004 agent 9806](https://8004scan.io/agents/celo/9806) |
| Bot | [@Earmarked_bot](https://t.me/Earmarked_bot) |
| Site | <https://earmark.chat>, docs at [/docs](https://earmark.chat/docs), live drive at [/live](https://earmark.chat/live). The original address, earmark-agent.onrender.com, still works |
| Tokens | 26 Celo stablecoins, every address checked on chain before listing; see [usage](docs/usage.md) |
| Bill payments | Nigerian electricity and airtime, and airtime in 140+ countries, through [AbaPay](https://agents.abapays.com) over x402, settled in USA₮ or USD₮ |
| FX | [Textile FX](https://textilecredit.com) RFQ swaps: USD₮ with cNGN, wARS, wBRL, wCOP, USDC and IDRX, and USA₮ into USD₮ |
| x402 | Drive #7 paid by an agent with no wallet UI: [settlement](https://celoscan.io/tx/0x5dbe0d9832d96f3b5e943a2de9d9af7e8759555692b5b3ddec48acbe1accb518) by Celo's facilitator, then [forwarded into the drive](https://celoscan.io/tx/0x671113b150af4f151add4b972ab64bfd75244882b2cf147fa66e7e1f565d4379). Client: `pnpm -F @earmark/agent x402:pay <id> <amount>` |

## How it works

1. Someone in the family or house group runs `/new 100 USDT 0xSchoolWallet Term 1 fees for Chioma`, or just describes it in a sentence. The agent creates a drive on Celo with the destination **locked at creation**.
2. `/split @ada 40 @emeka 30 @chidi 30` sets each person's share, or `/split all` divides it evenly between everyone the bot has heard from in the group.
3. Each person runs `/pay` and gets a personal link that works in any Celo wallet with a browser (MetaMask, Rabby, Valora, MiniPay's injected wallet). In a wallet with fee abstraction the gas comes out of the stablecoin; elsewhere it is a fraction of a cent in CELO.
4. A relative abroad, or another agent, pays a share over x402 in USD₮, USDC or USA₮, with no local bank account.
5. The agent watches the chain and reads the tally back into the chat: who paid, who is outstanding, how much is left. `/remind` pings whoever still owes.
6. Every contribution lands at the locked destination **in the same transaction**. The contract never holds a balance. (Bill drives are the exception described above: their locked destination is Earmark's own wallet, which pays the provider.)

Earmark pays a wallet address, not a bank account. It guarantees the money reaches the account the group named; it does not guarantee that account belongs to an institution. It is not yet listed in MiniPay Discover, so MiniPay users open the pay page in another Celo wallet for now.

## Agents Open for Business

Built from 20 November 2026. The attribution tag on this deploy is `celo_75d27c717f3d`.

A thrift round pays one locked address in cNGN on a date. `/round <address> <cNGN> <YYYY-MM-DD>` opens it. Only tracked USD₮ is swapped: an x402 seat, or a pull from an Altana session. The rest of the agent wallet is not spent. The round refuses a team wallet and refuses to send on any other tag. Textile's firm quote sells at least 1 USD₮, so a smaller round cannot settle.

`GET /x402/round` is a seat of 1 USD₮. A request with no Self Agent ID gets `401` and no price. A signed agent is checked on Celo, then pays. That seat is not forwarded into a drive. Human drive payments stay on `/x402/drive/:id` and are not gated. ERC-8004 agent 9806 is unchanged. The agent that paid the seat is Self Agent ID 232 at `0x0607eCDB3467757F2Fe79bb9b9aCc74b9B53a527`: funded in [0x82763799…](https://celoscan.io/tx/0x8276379951b8b583806a3b4c0f0c235a373037d80f841beb7265989038f41ff7), settled in [0x84adeac0…](https://celoscan.io/tx/0x84adeac0c3cb2cfcb277c9dc3b54f6c3f72b1d8814b5f3cf21280b4552e5bb3f).

An Altana session can fund the same round. The live session allows 5 USD₮ and 5 USDC a day, only those two contracts, until 31 December 2026. It cannot call Textile. The agent wallet sends the tagged swap. The session wallet is `0x10968FFa3b16511a2B6B15E0BEb6afC04F8e9284`, granted in [0xf126f575…](https://celoscan.io/tx/0xf126f5758423e5bcb701c58dd69f2456e7e353007668fdd59fe53e5e8c40fbd4), and it pulled 1 USD₮ in [0x27889acc…](https://celoscan.io/tx/0x27889acca8f40b51b57aefd085dfe5d26bbd4cff69efba5aa123bd285f73602d). `pnpm -F @earmark/agent altana:grant` quotes the fee. It sends only with `--send`.

`/signin <https url>` fills a stored Agent Vault login and does not fill a card. On 28 November 2026 it signed in at <https://www.outreachy.org/login/>.

Each row below is USD₮ sold on Textile by the agent `0x178977E82c4Df50D5a7465F4495170DFF9275363` and delivered to `0xC2F694688500FbCD0F78bBcBc1BDeb3d5A3e8272`. The tag is on every swap. Mexican pesos (wMXN) have no maker online, so that pair was not swapped. The last IDRX row sold 1.05 USD₮. Textile will not buy IDRX back below 18,451, and the earlier 18,443.45 was short of that.

| Coin | Received | Swap | Delivery |
|---|---|---|---|
| cNGN | 1,438.469451 | [0xa590f091…](https://celoscan.io/tx/0xa590f091a7a5736f86ddb3762b79541d7ef91d67b148c549b385267b1009e2aa) | [0x597c3851…](https://celoscan.io/tx/0x597c38513563f3d7b7abac385fc170fb3e1df1459406673f4c7d632583358af8) |
| cNGN | 1,438.719917 | [0x7815ffb7…](https://celoscan.io/tx/0x7815ffb7aebc13b723249356842451bbc376a8743175baf17a303a1602349c6e) | [0x20669c88…](https://celoscan.io/tx/0x20669c88fbda7eac9654bd0106a13b2364820339e242014b1208c01e32e6ead7) |
| cNGN | 1,440.569022 | [0x80a09b80…](https://celoscan.io/tx/0x80a09b80e008c6f28aba0c46db791be0f8d2616a401885c648210e72a1f722af) | [0x76fd164f…](https://celoscan.io/tx/0x76fd164f36db303f5ad29f54c02b24bca6ed81e2a5e361de71d810622a3b74a0) |
| IDRX | 18,443.45 | [0x3925a488…](https://celoscan.io/tx/0x3925a4886c257890d6028da912f07bd82064fd0f4ff649e85e3f379b9ee719e6) | [0xd97f0219…](https://celoscan.io/tx/0xd97f0219c8c75d0e06aaa2e4b644b381f383ceb9cb52f53f23c817c325b950e6) |
| IDRX | 19,381.71 | [0xd3542305…](https://celoscan.io/tx/0xd35423057e54b381c306adc2e601ed69e04c31a7a0b85a96e62d880ce3d94b4a) | [0xe5e5610a…](https://celoscan.io/tx/0xe5e5610a7dc7719d2e91fc7eb4e20925b2c2186c061f345cee2e93db5308a87b) |
| wARS | 1,743.304813002062740079 | [0x6719565f…](https://celoscan.io/tx/0x6719565f2089d57c20398b375f03e912c62110f208910903e277767b5073ee43) | [0xc1c86273…](https://celoscan.io/tx/0xc1c86273b14d86235e3c4085fe18e7d790bea3e7e54afadff0acbc490519d6de) |
| wBRL | 5.559169395089412322 | [0xf4212288…](https://celoscan.io/tx/0xf4212288385b3fc3b5c5bd72d5157e16bf27b6989ae86c961510ab2b59848737) | [0xcef08e4a…](https://celoscan.io/tx/0xcef08e4aefdde3393b7dfb90e85104bd44816c1cb28e5663acb487a6fefa83b6) |
| wCOP | 3,471.96524565570696337 | [0x060ac05f…](https://celoscan.io/tx/0x060ac05f9d4fe39f2f347aba6dd480ef7794b2987a5851a4805b09fa2e885abb) | [0x613860d0…](https://celoscan.io/tx/0x613860d0fa5cb8cd17d5971cdcdb7f4d88f09300c6e3a50c4752d2bd54ce99dd) |

The wBRL delivery is a plain transfer. That token reverts when the attribution suffix is attached, so the tag is on the swap only. The first two cNGN deliveries, 2,877.189368 together, were later sent on by that wallet. The 1,440.569022 cNGN row is a separate payment.

## Docs

- [What Earmark is, and what it can actually pay](docs/README.md)
- [What people use it for](docs/usecases.md)
- [How it works](docs/how-it-works.md)
- [Using it, and testing it end to end](docs/usage.md)
- [Architecture](docs/architecture.md)
- [FAQ](docs/faq.md)
- [Roadmap](docs/roadmap.md)
- [Privacy and terms](docs/privacy.md)

## For builders

Everything below is for people reading the code.

### How to run it

Node 24 and pnpm 11. Nothing here needs an API key, a wallet or any funds.

```bash
pnpm install
pnpm test        # contract tests, 117 agent tests, askbots
pnpm build:web   # the website
pnpm compile     # the contract
```

The whole suite runs offline on a clean checkout: the tests bring their own fixtures and never
reach the network, a chain or a real database. CI runs exactly these commands with no `.env`
present, so a green badge means it works for you too.

To run the agent itself, which does need secrets, copy `.env.example` to `.env` and fill it in.
`PUBLIC_URL`, `TELEGRAM_BOT_TOKEN`, `AGENT_PRIVATE_KEY`, `EARMARK_ADDRESS` and `DATABASE_URL`
are the minimum; everything else degrades gracefully when missing. Then:

```bash
pnpm dev:agent   # bot + HTTP + x402 on :3010
pnpm dev:web     # the website on :5173, proxying /api to the agent
```

Set `EARMARK_API=https://earmark.chat` to work on the UI against the live API instead.

### The mechanism

`Earmark.sol` is deliberately small. `createDrive` records `(token, destination, collector, target, deadline, label)`. `contribute` pulls from the payer and calls `safeTransferFrom(payer -> destination)` in one call, so there is no custody, no withdrawal function, and no admin key that can redirect funds. The only privileged action is `close`, which stops further contributions and cannot move money.

That is the whole trust story: the destination is fixed before the first naira arrives, and it is visible on chain to everyone in the group.

### Repo layout

| Path | What |
|---|---|
| `contracts/` | `Earmark.sol`, tests, deploy script (Hardhat + viem) |
| `agent/` | Telegram bot, chain watcher, HTTP + x402 server |
| `web/` | Landing page, pay page, dashboard and docs (React, Tailwind, Framer Motion, GSAP) |
| `scripts/` | Playwright screenshot check, both themes |
| `askbots/` | Pinned AskBots 0.2.0 wrapper and the round-one submission. `pnpm askbots` |

### Celo primitives used

- **Attribution tags (ERC-8021)** on every transaction, via `@celo/attribution-tags`.
- **Fee abstraction**: the agent's own transactions pay gas in the stablecoin through the fee adapters, and Mento tokens are their own fee currency.
- **x402**: every open drive is a 402 endpoint at `/x402/drive/:id`, settled through `https://api.x402.celo.org` (USDT, USDC, USAT).
- **ERC-8004** identity for the agent, registered in the Celo Identity Registry.
- **Self**: proof of personhood on whoever opens a drive. Self Enterprise deploys a soulbound token
  contract per flow on Celo and pays the mint gas, so the gate is a single `balanceOf(wallet) >= 1`
  read. A Telegram account is bound to a wallet by a signed message before that read counts, so a
  verified address cannot simply be claimed by someone else. Enforcement is opt-in (`SELF_ENFORCE=1`)
  because Self does not yet accept every document; Nigerian passports show Coming Soon in the Self app.
- **Cencori** reads a free-text `/new`. The model may only locate values that appear in the message,
  never supply them: the address, the digits and the ticker are all checked back against what was typed.
- **Chainstack** RPC as the primary endpoint with Forno as fallback; browsers are only ever given the public one.
- **buy** ([usebuy.ai](https://usebuy.ai)): Earmark buys the model that reads a sentence, and a backup Celo node, per call over x402 from its own wallet, in USDC, under a daily cap. Every paid call is listed at [`/api/buy`](https://earmark.chat/api/buy). A member's own agent can pay their share the same way: **Pay my share** prints the `npx @celo/buy curl` command.

### Token addresses (Celo mainnet, verified on chain)

The four most used; the full list of 26, with decimals and fee currencies, is in [`agent/src/config.ts`](agent/src/config.ts).

| Token | Address | Decimals | Gas adapter |
|---|---|---|---|
| USDT | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` | 6 | `0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72` |
| USDC | `0xcebA9300f2b948710d2653dD7B07f33A8B32118C` | 6 | `0x2F25deB3848C207fc8E0c34035B3Ba7fC157602B` |
| USAT | `0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771` | 6 | `0x0357EE22278c922e1D36cFe6b899269b161880C4` |
| cNGN | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` | 6 | not a gas token |

### Try it locally, no mainnet needed

Four terminals, or run the first two and background them.

```bash
pnpm install
pnpm compile
pnpm chain                  # terminal 1: Hardhat node on 8545
pnpm seed                   # terminal 2: deploys Earmark + a 6 decimal test token, opens two drives
```

`pnpm seed` prints an `EARMARK_ADDRESS`. Put it in the agent's environment and start the stack:

```bash
pnpm build:web              # the agent serves web/dist
cd agent && CELO_RPC_URL=http://127.0.0.1:8545 EARMARK_ADDRESS=<from seed> pnpm start
```

Open <http://localhost:3010>. The landing page is at `/`, a funded drive is at `/d/1`, and the API is at
`/api/drive/1` and `/api/stats`. The seeded drive shows 270 of 450 raised from two payers, read from the
local chain rather than from fixtures.

For front end work with hot reload, run `pnpm dev:web` (port 5173) alongside the agent; Vite proxies `/api`
to 3010, or set `EARMARK_API=https://earmark.chat` to work on the UI against the live API.
Paying from the browser needs an injected wallet, so the pay button is the one part that wants MetaMask
or another Celo wallet.

```bash
pnpm test                   # contract, agent, and AskBots wrapper tests
pnpm shots                  # screenshots both themes and reports console errors
pnpm askbots                # dry-run the AskBots submission (0.2.0, spends nothing)
pnpm askbots:dashboard      # gasless Google Sign-In path. Do not npx askbots (that was 0.1.1)
```

### Going to mainnet

```bash
cp .env.example .env        # fill in the values
pnpm deploy                 # deploys Earmark to Celo mainnet, prints EARMARK_ADDRESS
pnpm register:8004          # registers the agent, prints ERC8004_AGENT_ID
pnpm dev:agent
```

`ATTRIBUTION_TAG` must be set before deploying: the tag is issued at registration on celobuilders.xyz and every transaction that lacks it is invisible to the leaderboard.

### Deploying

`render.yaml` is a Render blueprint for the agent. The plan is `free`, which works only because no
state lives on the instance: the database is Turso (libSQL) and Render's filesystem is wiped on every
restart, redeploy and spin-down.

Two things are required for a free instance to behave:

1. A **Turso database**. Create one, then set `DATABASE_URL` and `DATABASE_AUTH_TOKEN` in the Render
   dashboard. Unset locally, the same code opens a local libSQL file instead, so development needs
   no account.
2. A **cron ping** to `https://earmark.chat/api/health` every 10 minutes (cron-job.org
   is enough). Render suspends a free service after 15 idle minutes, and the Telegram long poll is
   outbound traffic, so without an inbound ping the bot stops answering, instalment nudges never
   fire and the x402 sweeper stalls.

`AGENT_PRIVATE_KEY`, `TELEGRAM_BOT_TOKEN` and `X402_API_KEY` are also set in the dashboard. Every
secret is marked `sync: false` so none of them are committed.

## License

MIT
