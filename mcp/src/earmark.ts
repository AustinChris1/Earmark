import { privateKeyToAccount } from "viem/accounts";
import { x402Client } from "@x402/core/client";
import { x402HTTPClient } from "@x402/core/http";
import { registerExactEvmScheme } from "@x402/evm/exact/client";
import { SelfAgent } from "@selfxyz/agent-sdk";

type Hex = `0x${string}`;
const hex = (k: string): Hex => (k.startsWith("0x") ? k : `0x${k}`) as Hex;

export type BillArgs = {
  coin: string;
  number: string;
  provider?: string;
  naira?: number;
  country?: string;
  operator?: string;
  plan?: string;
};

/** A small client for Earmark's public API. Each method returns the API's JSON or throws its reason. */
export class Earmark {
  readonly base: string;
  private self: SelfAgent | null;
  private payerKey?: string;

  constructor(o: { base: string; selfKey?: string; payerKey?: string }) {
    this.base = o.base.replace(/\/$/, "");
    this.self = o.selfKey ? new SelfAgent({ privateKey: hex(o.selfKey), network: "mainnet" }) : null;
    this.payerKey = o.payerKey;
  }

  private async json(res: Response) {
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {}
    if (!res.ok) {
      const reason = (body as { error?: string })?.error ?? (typeof body === "string" ? body.slice(0, 300) : res.statusText);
      throw new Error(`Earmark refused (${res.status}): ${reason}`);
    }
    return body;
  }

  private get(path: string, query: Record<string, string | number | undefined> = {}) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== "") q.set(k, String(v));
    const qs = q.toString();
    return fetch(`${this.base}${path}${qs ? `?${qs}` : ""}`).then((r) => this.json(r));
  }

  /** A request signed with the Self agent's key. The body is signed byte for byte, so it is serialised once. */
  private async signed(method: "GET" | "POST" | "DELETE", path: string, payload?: unknown) {
    if (!this.self) throw new Error("This needs SELF_AGENT_KEY: the key of an agent registered with Self Agent ID (app.ai.self.xyz).");
    const url = `${this.base}${path}`;
    const body = payload === undefined ? undefined : JSON.stringify(payload);
    const headers = await this.self.signRequest(method, url, body);
    return fetch(url, { method, headers: body ? { ...headers, "content-type": "application/json" } : headers, body }).then((r) => this.json(r));
  }

  private signedPost(path: string, payload: unknown) {
    return this.signed("POST", path, payload);
  }

  /** Webhooks: Earmark POSTs to `url` when a drive is paid, fills or closes. Leave drive out for every drive this agent opens. */
  addWebhook(a: { url: string; drive?: string; events?: string[] }) {
    return this.signedPost("/api/agent/hooks", a);
  }

  listWebhooks() {
    return this.signed("GET", "/api/agent/hooks");
  }

  removeWebhook(id: string) {
    return this.signed("DELETE", `/api/agent/hooks/${encodeURIComponent(id)}`);
  }

  testWebhook(id: string, drive?: string) {
    return this.signedPost(`/api/agent/hooks/${encodeURIComponent(id)}/test`, drive ? { drive } : {});
  }

  drive(code: string) {
    return this.get(`/api/drive/${encodeURIComponent(code.trim())}`);
  }

  async billOptions(country?: string, operator?: string) {
    if (country || operator) return this.get("/api/bills/intl", { country, operator });
    const [nigeria, abroad] = await Promise.all([this.get("/api/bills/providers"), this.get("/api/bills/intl")]);
    return { nigeria, abroad };
  }

  quoteBill(a: BillArgs) {
    return this.get("/api/bills/quote", { ...a });
  }

  openDrive(a: { coin: string; destination: string; amount: string; label: string; chain?: string }) {
    return this.signedPost("/api/agent/drives", a);
  }

  openBillDrive(a: BillArgs) {
    const body = a.country
      ? { coin: a.coin, country: a.country, operator: a.operator, plan: a.plan, number: a.number }
      : { coin: a.coin, provider: a.provider, number: a.number, naira: a.naira };
    return this.signedPost("/api/agent/bill-drives", body);
  }

  /** What a country sells through Bitrefill. A long list is trimmed to what matches `search`. */
  async shopCatalogue(country: string, kind?: "topup" | "gift", search?: string) {
    const out = (await this.get("/api/shop/catalogue", { country })) as { country: string; items: { id: string; name: string; kind: string; categories: string[] }[] };
    const q = search?.toLowerCase();
    const items = out.items.filter((i) => (!kind || i.kind === kind) && (!q || i.name.toLowerCase().includes(q) || i.categories.some((c) => c.includes(q))));
    return { country: out.country, count: items.length, items: items.slice(0, 40) };
  }

  quotePurchase(a: { product: string; value: number; phone?: string; chain?: string }) {
    return this.get("/api/shop/quote", { ...a });
  }

  openShopDrive(a: { product: string; value: number; phone?: string; chain?: string }) {
    return this.signedPost("/api/agent/shop-drives", a);
  }

  giftCode(code: string) {
    return this.signed("GET", `/api/agent/shop-drives/${encodeURIComponent(code.trim())}/code`);
  }

  /** Pays over x402: ask, get a 402 naming the coin and amount, sign an EIP-3009 authorisation, retry. */
  async pay(code: string, amount: string, name = "an agent") {
    if (!this.payerKey) throw new Error("Paying needs X402_PAYER_KEY: a Celo wallet key holding the drive's coin.");
    const signer = privateKeyToAccount(hex(this.payerKey));
    if (this.self && this.self.address.toLowerCase() !== signer.address.toLowerCase()) {
      throw new Error(
        `X402_PAYER_KEY (${signer.address}) is not the Self agent's wallet (${this.self.address}). Earmark only records a signed payment from the agent's own wallet; use the same key, or unset SELF_AGENT_KEY to pay unsigned.`,
      );
    }
    // The drive picks the coin, and the amount was chosen by the caller, so the client accepts what the 402 names.
    const client = registerExactEvmScheme(new x402Client().setSpendControls(false), { signer, networks: ["eip155:42220"] });
    const http = new x402HTTPClient(client);
    const url = `${this.base}/x402/drive/${encodeURIComponent(code.trim())}?amt=${encodeURIComponent(amount)}&name=${encodeURIComponent(name)}`;
    const signed = async (): Promise<Record<string, string>> => (this.self ? await this.self.signRequest("GET", url) : {});

    const first = await fetch(url, { headers: await signed() });
    if (first.status !== 402) return this.json(first);
    const required = http.getPaymentRequiredResponse((h) => first.headers.get(h), await first.json().catch(() => undefined));
    const offer = required.accepts[0];
    if (!offer) throw new Error("Earmark asked for payment but named no way to pay.");

    const payload = await http.createPaymentPayload(required);
    const paid = await fetch(url, { headers: { ...http.encodePaymentSignatureHeader(payload), ...(await signed()) } });
    if (paid.status === 402) {
      const again = http.getPaymentRequiredResponse((h) => paid.headers.get(h), undefined);
      throw new Error(`Payment refused: ${again.error ?? "no reason given"}`);
    }
    const out = (await this.json(paid)) as Record<string, unknown>;
    const settled = paid.headers.get("payment-response") ? http.getPaymentSettleResponse((h) => paid.headers.get(h)) : undefined;
    return { ...out, payer: signer.address, asset: offer.asset, baseUnits: offer.amount, settlement: settled };
  }
}
