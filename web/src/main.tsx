import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Landing } from "./routes/Landing";
import { DrivePage } from "./routes/Drive";
import { LivePage } from "./routes/Live";
import { VerifyPage } from "./routes/Verify";
import { OrderPage } from "./routes/Order";
import { AgentsPage } from "./routes/Agents";
import { AppPage } from "./routes/App";
import { DocsPage } from "./routes/Docs";
import { discoverWallet } from "./lib/wallet";
import { AppToaster, notify } from "./lib/notify";
import { getAddress } from "viem";
import "./index.css";

discoverWallet();

// The wallet's own events, whichever page is open.
window.ethereum?.on?.("accountsChanged", (accounts) => {
  const [a] = (accounts as string[]) ?? [];
  if (a) notify.connected(getAddress(a));
  else notify.info("Wallet disconnected");
});
// Only a network Earmark does not run on is worth a word; the list comes from the server, Celo if it cannot say.
window.ethereum?.on?.("chainChanged", (id) => {
  void fetch("/api/config")
    .then((r) => r.json())
    .then((c: { chains?: { id: number }[] }) => (c.chains?.length ? c.chains.map((x) => x.id) : [42220]))
    .catch(() => [42220])
    .then((live) => {
      if (live.includes(Number(id))) return;
      notify.info(live.length > 1 ? "Your wallet is on a network Earmark does not use" : "Your wallet left Celo", "Earmark will ask to switch when you pay.");
    });
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/live" element={<LivePage />} />
        <Route path="/d/:id" element={<DrivePage />} />
        <Route path="/verify" element={<VerifyPage />} />
        <Route path="/order/:token" element={<OrderPage />} />
        <Route path="/agents" element={<AgentsPage />} />
        <Route path="/app" element={<AppPage />} />
        <Route path="/docs" element={<DocsPage />} />
        <Route path="/docs/:page" element={<DocsPage />} />
      </Routes>
    </BrowserRouter>
    <AppToaster />
  </StrictMode>,
);
