/**
 * Agent Vault sign-in. The proxy types the real password. This process only ever holds mock tokens,
 * and it never fills a card. A login is not a purchase, so the outcome is not recorded as one.
 */

const MISSING = "Agent Vault needs SELF_AGENT_PAY_API_KEY, SELF_AGENT_PAY_PROXY_URL and SELF_AGENT_PAY_API_URL.";

export function vaultConfigured(): boolean {
  return !!(
    process.env.SELF_AGENT_PAY_API_KEY &&
    process.env.SELF_AGENT_PAY_PROXY_URL &&
    process.env.SELF_AGENT_PAY_API_URL
  );
}

type Login = {
  hasTotp?: boolean;
  tokens?: { email?: string; username?: string; password?: string; totp?: string };
};

type PageLike = {
  goto: (url: string, opts?: { waitUntil?: string }) => Promise<unknown>;
  fill: (selector: string, value: string) => Promise<unknown>;
  click: (selector: string) => Promise<unknown>;
  locator: (selector: string) => { count: () => Promise<number>; first: () => { fill: (value: string) => Promise<unknown> } };
};

type BrowserLike = {
  newPage: () => Promise<PageLike>;
  close: () => Promise<void>;
};

type VaultSdk = {
  chromium: { launch: () => Promise<BrowserLike> };
  tokensForUrl: (url: string) => Promise<{ logins?: Login[] }>;
};

function safeDetail(msg: string): string {
  return msg.replace(/av_[a-z0-9_]+/gi, "[token]").slice(0, 300);
}

export async function signInTo(rawUrl: string): Promise<{ ok: boolean; detail: string }> {
  if (!vaultConfigured()) return { ok: false, detail: MISSING };
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { ok: false, detail: "That is not a URL." };
  }
  if (url.protocol !== "https:") return { ok: false, detail: "Sign-in only opens an https site." };

  let sdk: VaultSdk;
  try {
    sdk = (await import("@agentvault/playwright")) as VaultSdk;
  } catch {
    return { ok: false, detail: "The Agent Vault SDK is not installed." };
  }

  let login: Login | undefined;
  try {
    const catalog = await sdk.tokensForUrl(url.toString());
    login = catalog.logins?.[0];
  } catch (e) {
    return { ok: false, detail: safeDetail((e as Error).message || "Agent Vault refused the catalog.") };
  }
  if (!login) return { ok: false, detail: "No login is stored for that site." };
  const id = login.tokens?.email || login.tokens?.username;
  if (!id || !login.tokens?.password) return { ok: false, detail: "That login has no identifier or password token." };

  let browser: BrowserLike | undefined;
  try {
    browser = await sdk.chromium.launch();
    const page = await browser.newPage();
    await page.goto(url.toString(), { waitUntil: "domcontentloaded" });
    await page.fill('input[type="email"], input[name="email"], input[autocomplete="username"], input[name="username"]', id);
    await page.fill('input[type="password"]', login.tokens.password);
    await page.click('button[type="submit"], input[type="submit"]');
    if (login.hasTotp && login.tokens.totp) {
      const totp = page.locator('input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="totp" i]');
      if (await totp.count()) await totp.first().fill(login.tokens.totp);
    }
    return { ok: true, detail: "The stored login was filled and submitted. No card was used." };
  } catch (e) {
    return { ok: false, detail: safeDetail((e as Error).message || "Sign-in failed.") };
  } finally {
    await browser?.close().catch(() => {});
  }
}
