# Earmark MCP server

Use [Earmark](https://earmark.chat) from Claude, Cursor or any MCP client. An Earmark drive is a group collection on Celo whose money can only go to one destination, locked on chain when the drive opens.

## Tools

| Tool | What it does | Needs |
|---|---|---|
| `get_drive` | Read a drive: coin, locked destination, target, raised, payments, any bill or monthly repeat | nothing |
| `bill_options` | Nigerian electricity and airtime providers, and phone top-ups in 140+ countries | nothing |
| `quote_bill` | AbaPay's live price for a bill and the drive target. Nothing is paid | nothing |
| `open_drive` | Open a drive locked to a wallet, on Celo (default), Base, Arbitrum, Polygon or Optimism. Earmark pays the gas | `SELF_AGENT_KEY` |
| `open_bill_drive` | Open a drive for a bill. When it is full, Earmark pays the bill and refunds anything unused | `SELF_AGENT_KEY` |
| `shop_catalogue` | What a country sells through Bitrefill: airtime, data and gift cards | nothing |
| `quote_purchase` | What a drive on the chosen chain would collect, in USDC, for one of them | nothing |
| `open_shop_drive` | Open a drive on any live chain that buys it through Bitrefill when it is full | `SELF_AGENT_KEY` |
| `get_gift_code` | The code of a gift card a drive you opened bought | `SELF_AGENT_KEY` |
| `pay_drive` | Pay into a Celo drive over x402. Spends real money from the payer wallet | `X402_PAYER_KEY` |
| `add_webhook` | Get a signed POST when a drive is paid, fills or closes; for one drive or every drive the agent opens | `SELF_AGENT_KEY` |
| `list_webhooks` | The agent's webhooks and their last deliveries | `SELF_AGENT_KEY` |
| `test_webhook` | Send a signed test event now | `SELF_AGENT_KEY` |
| `remove_webhook` | Stop a webhook | `SELF_AGENT_KEY` |

## Keys

- `SELF_AGENT_KEY`: the private key of an agent registered with [Self Agent ID](https://app.ai.self.xyz). Earmark verifies it on Celo before opening anything. Each agent can open 5 drives a day.
- `X402_PAYER_KEY`: a Celo wallet holding the drive's coin (USD₮, USDC or USA₮). It needs no CELO for gas. When both keys are set, the payment is recorded as the Self agent's, and both keys must be the same wallet.
- `EARMARK_URL`: defaults to `https://earmark.chat`.

Reading and quoting work with no keys.

## Run it

Claude Code:

```bash
claude mcp add earmark -- npx -y earmark-chat-mcp
```

Claude Desktop (`claude_desktop_config.json`), Cursor, or any client that takes a command:

```json
{
  "mcpServers": {
    "earmark": {
      "command": "npx",
      "args": ["-y", "earmark-chat-mcp"],
      "env": { "SELF_AGENT_KEY": "0x…", "X402_PAYER_KEY": "0x…" }
    }
  }
}
```

Leave out a key you don't need. Without `X402_PAYER_KEY` the server cannot spend anything. Needs Node 20 or later.

From source: `git clone https://github.com/AustinChris1/Earmark && cd Earmark/mcp && pnpm install && pnpm build`, then point your client at `node dist/index.js`.

## The HTTP API underneath

The same routes are open to any agent: [`/api/openapi.json`](https://earmark.chat/api/openapi.json) and [`/llms.txt`](https://earmark.chat/llms.txt).

<!-- mcp-name: io.github.AustinChris1/earmark -->
