import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "../scripts/serve.mjs";
import { TunnelSession } from "../site/tunnel/session.js";

export const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "site");

export async function startServer() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { server, origin, close: () => new Promise((resolve) => server.close(resolve)) };
}

export function importFromSite(url) {
  const file = path.join(siteRoot, new URL(url).pathname);
  return import(pathToFileURL(file).href);
}

export function makeSession(origin, overrides = {}) {
  const session = new TunnelSession({
    trustedOrigin: origin,
    importModule: importFromSite,
    tunnelNetworkText: readFileSync(path.join(siteRoot, "wind_tunnel.network.json"), "utf8"),
  });
  session.configure({ routerUrl: `${origin}/mock-llm/v1`, apiKey: "sk-test-not-a-real-key", model: "scripted", maxUsd: 5, seed: "test-seed", ...overrides });
  return session;
}
