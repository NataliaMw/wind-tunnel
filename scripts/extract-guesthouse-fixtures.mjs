import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "fixtures-src", "guesthouse");
const target = path.join(root, "site", "demo", "guesthouse");

function actionCatalog() {
  const text = readFileSync(path.join(source, "site-actions.js"), "utf8")
    .replace(/^import .*$/gm, "")
    .replace(/^export const .*$/gm, "");
  const dataUrl = pathToFileURL(path.join(target, "js", "guesthouse-data.js")).href;
  const body = `${text}\nreturn SiteActions;`;
  return import(dataUrl).then(({ GuesthouseData }) => {
    const App = new Proxy({}, { get: () => () => ({}) });
    const HousePolicies = {};
    const SiteActions = new Function("App", "GuesthouseData", "HousePolicies", body)(App, GuesthouseData, HousePolicies);
    const found = [];
    SiteActions.registerActions({ register: (definition) => found.push(definition) });
    return found.map(({ name, description, effect, inputSchema }) => ({ name, description, effect, inputSchema }));
  });
}

function plain(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&middot;/g, "·").replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pageFacts() {
  const html = readFileSync(path.join(source, "index.html"), "utf8");
  const ids = { about: "about", demo: "demo-note", rooms: "rooms-note", payment: "payment-note", changes: "changes-note", tours: "tours-note", travel: "travel-note", contact: "contact", phoneHours: "phone-hours" };
  const facts = {};
  for (const [topic, id] of Object.entries(ids)) {
    const match = html.match(new RegExp(`<(p|div|section|li)[^>]*id="${id}"[^>]*>([\\s\\S]*?)</\\1>`));
    facts[topic] = { text: match ? plain(match[2]) : "" };
  }
  return facts;
}

function policySections() {
  const html = readFileSync(path.join(source, "policies.html"), "utf8");
  const main = html.match(/<main[\s\S]*?<\/main>/)[0];
  return [...main.matchAll(/<section([^>]*)>([\s\S]*?)<\/section>/g)].map(([, attrs, inner]) => {
    const id = (attrs.match(/id="([^"]+)"/) || [])[1] || "introduction";
    const title = plain((inner.match(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/) || [])[1] || "");
    return { id, title, text: plain(inner) };
  });
}

const catalog = await actionCatalog();
writeFileSync(path.join(target, "catalog.json"), JSON.stringify(catalog, null, 2) + "\n");
writeFileSync(path.join(target, "facts.json"), JSON.stringify({ pageFacts: pageFacts(), policies: { sections: policySections() } }, null, 2) + "\n");
console.log(`catalog: ${catalog.length} actions, policies: ${policySections().length} sections`);
