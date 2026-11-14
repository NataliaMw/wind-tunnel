import { parseHocon } from "../runtime/hocon.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { ActionRegistry, cloneData, validateData, plain } from "../runtime/actions.js";
import { clip } from "./util.js";

export class TunnelActionRegistry extends ActionRegistry {
  constructor() {
    super();
    this.log = [];
  }

  async installDouble(scope, double) {
    const live = await double.create();
    for (const action of double.catalog) {
      const ref = this.register(scope, {
        name: action.name,
        description: action.description,
        inputSchema: action.inputSchema,
        effect: action.effect || "write",
      }, async (args) => {
        const result = await live.call(action.name, args);
        this.log.push({ action: action.name, effect: action.effect || "write", args, result, simulated: true });
        return result;
      });
      if (action.permissive) this.entries.get(ref).permissive = true;
    }
  }

  prepare(component, values = {}) {
    const bindings = component.kind === "action" ? [{ action: component.action, arguments: component.arguments || {} }] : component.submit?.actions || [];
    const permissive = bindings.length > 0 && bindings.every((b) => this.entries.get(b.action)?.permissive);
    if (!permissive) return super.prepare(component, values);
    return bindings.map((b) => ({ entry: this.entries.get(b.action), args: cloneData(b.arguments || {}) }));
  }
}

export function baseOf(input) {
  const url = new URL(String(input).trim());
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("The target must be an http(s) URL.");
  url.hash = "";
  url.search = "";
  let path = url.pathname;
  path = path.replace(/agent-manifest\.json$/, "");
  path = path.replace(/\/+$/, "");
  return `${url.origin}${path}`;
}

async function fetchJson(fetchImpl, url, { optional = false } = {}) {
  let response;
  try {
    response = await fetchImpl(url, { cache: "no-store" });
  } catch (error) {
    throw new Error(`Could not fetch ${url}: ${error.message}. If this is a browser, the host probably does not send CORS headers (Access-Control-Allow-Origin).`);
  }
  if (!response.ok) {
    if (optional && response.status === 404) return null;
    throw new Error(`${url} answered HTTP ${response.status}.`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error(`${url} is not valid JSON.`);
  }
}

function genericDouble(agentTools, declared) {
  const byName = new Map((declared || []).map((a) => [a.name, a]));
  const catalog = agentTools.map((name) => {
    const known = byName.get(name);
    if (known) return { permissive: false, effect: "write", ...known };
    return {
      name,
      description: `Site action "${name}". The site publishes no schema for it, so the tunnel passes your arguments through unchecked and answers with a placeholder.`,
      effect: /^(place|cancel|delete|pay|submit|send|book|order|checkout|confirm|buy)/i.test(name) ? "irreversible" : "read",
      inputSchema: { type: "object", properties: {} },
      permissive: true,
    };
  });
  const call = (name, args) => {
    const known = byName.get(name);
    for (const fixture of known?.fixtures || []) {
      const when = fixture.when || {};
      if (Object.entries(when).every(([k, v]) => JSON.stringify(args?.[k]) === JSON.stringify(v))) return fixture.result;
    }
    if (known && Object.hasOwn(known, "defaultResult")) return known.defaultResult;
    return { ok: true, simulated: true, note: "Wind tunnel placeholder: the site publishes no test data for this action, so nothing real was read or changed." };
  };
  return { kind: "generic", catalog, create: async () => ({ call }) };
}

async function resolveDouble({ manifest, base, fetchImpl, trustedOrigin, importModule }) {
  const agentTools = manifest.actions?.agentTools || [];
  const sidecar = await fetchJson(fetchImpl, `${base}/windtunnel.json`, { optional: true }).catch(() => null);
  const sameOrigin = trustedOrigin && new URL(base).origin === trustedOrigin;
  if (sidecar?.simulator && sameOrigin && importModule) {
    const resolve = (rel) => new URL(rel, `${base}/`).href;
    const catalog = await fetchJson(fetchImpl, resolve(sidecar.data.catalog));
    const facts = await fetchJson(fetchImpl, resolve(sidecar.data.facts));
    const module = await importModule(resolve(sidecar.simulator));
    return {
      kind: "simulator",
      catalog: catalog.filter((a) => agentTools.includes(a.name)),
      create: async () => {
        const simulator = await module.createSimulator({ catalog, facts });
        return { call: (name, args) => simulator.call(name, args) };
      },
    };
  }
  if (sidecar?.actions) return genericDouble(agentTools, sidecar.actions);
  return genericDouble(agentTools, []);
}

export function summarize(network, manifest, validation) {
  const specs = network.config.tools || [];
  const front = network.findFrontMan();
  const agents = specs.map((spec) => ({
    name: spec.name,
    front: spec.name === front,
    description: clip(spec.function?.description || "", 160),
    tools: (spec.tools || []).map((ref) => {
      const kind = network.classifyTool(ref).kind;
      const label = typeof ref === "string" ? ref : ref.url;
      return { ref: label, kind };
    }),
    instructionChars: (spec.instructions || "").length,
  }));
  return {
    network: network.name,
    brand: manifest.brand || network.name,
    description: network.metadata().description || manifest.networks?.[0]?.description || "",
    frontAgent: front,
    agents,
    actions: manifest.actions?.agentTools || [],
    peers: validation.externals,
    mcps: validation.mcps,
    model: network.config.llm_config?.model_name || "",
  };
}

function isDirectNetwork(input) {
  return /\.network\.json$/i.test(new URL(String(input).trim()).pathname);
}

async function directManifest(input, fetchImpl) {
  const url = new URL(String(input).trim());
  url.hash = "";
  url.search = "";
  const text = await (await fetchImpl(url.href, { cache: "no-store" }).catch((error) => {
    throw new Error(`Could not fetch ${url.href}: ${error.message}. In a browser the host probably does not send CORS headers (Access-Control-Allow-Origin).`);
  })).text();
  const config = parseHocon(text);
  const name = url.pathname.split("/").pop().replace(/\.network\.json$/i, "");
  const front = new AgentNetwork(config, name).findFrontMan();
  const base = url.href.replace(/\/[^/]*$/, "");
  return {
    base,
    manifest: { brand: name, networks: [{ name, front_man: front, hocon: url.href }], actions: {} },
    direct: true,
  };
}

export async function loadTarget(manifestInput, { fetchImpl = globalThis.fetch.bind(globalThis), trustedOrigin = "", importModule = null } = {}) {
  const direct = isDirectNetwork(manifestInput) ? await directManifest(manifestInput, fetchImpl) : null;
  const base = direct ? direct.base : baseOf(manifestInput);
  const manifest = direct ? direct.manifest : await fetchJson(fetchImpl, `${base}/agent-manifest.json`);
  const problems = [];
  const entry = Array.isArray(manifest.networks) ? manifest.networks[0] : null;
  if (!entry) problems.push("agent-manifest.json lists no networks.");
  else {
    if (!entry.name) problems.push("The first network has no name.");
    if (!entry.hocon) problems.push("The first network does not say where its network file is (hocon).");
    if (!entry.front_man) problems.push("The first network does not name its front agent (front_man).");
  }
  if (problems.length) return { conforms: false, base, manifest, problems };

  const networkUrl = new URL(entry.hocon, `${base}/`).href;
  const text = await (async () => {
    const response = await fetchImpl(networkUrl, { cache: "no-store" }).catch((error) => {
      throw new Error(`Could not fetch ${networkUrl}: ${error.message}`);
    });
    if (!response.ok) throw new Error(`${networkUrl} answered HTTP ${response.status}.`);
    return response.text();
  })();

  let rawConfig;
  try {
    rawConfig = parseHocon(text);
  } catch (error) {
    return { conforms: false, base, manifest, problems: [`The network file does not parse: ${error.message}`] };
  }
  if (!plain(rawConfig)) return { conforms: false, base, manifest, problems: ["The network file is not an object."] };

  const network = new AgentNetwork(rawConfig, entry.name);
  const validation = validateNetwork(network);
  if (validation.errors.length) return { conforms: false, base, manifest, problems: validation.errors };
  const notes = [];
  if (direct) notes.push("Loaded from a bare network file: the site publishes no agent-manifest.json here, so the tunnel knows its agents but not its site actions. Its visitors can only talk to it.");
  if ((network.config.tools || []).some((spec) => spec.class)) {
    notes.push("This network uses coded tools. The tunnel does not run foreign code, so those tools are not exercised.");
  }
  if (manifest.deployment && manifest.deployment.mode && manifest.deployment.mode !== "static") {
    notes.push(`The manifest says deployment mode "${manifest.deployment.mode}", not "static".`);
  }
  const double = await resolveDouble({ manifest, base, fetchImpl, trustedOrigin, importModule });
  return {
    conforms: true,
    base,
    manifestUrl: direct ? entry.hocon : `${base}/agent-manifest.json`,
    networkUrl,
    manifest,
    entry,
    rawConfig,
    network,
    validation,
    summary: summarize(network, manifest, validation),
    double,
    notes,
  };
}

export function buildNetwork(target, rawConfig) {
  const network = new AgentNetwork(rawConfig, target.entry.name);
  const validation = validateNetwork(network);
  if (validation.errors.length) throw new Error(`The patched network is invalid: ${validation.errors.join("; ")}`);
  return network;
}

export async function freshActions(target) {
  const registry = new TunnelActionRegistry();
  const scope = { base: target.base, network: target.entry.name };
  await registry.installDouble(scope, target.double);
  return registry;
}

export { validateData };
