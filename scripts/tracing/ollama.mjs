export function ollamaOrigin(routerUrl) {
  return new URL(routerUrl).origin;
}

export async function deriveContextModel(routerUrl, baseModel, contextTokens) {
  const name = `wt-${baseModel.replace(/[^a-z0-9]+/gi, "-")}:ctx${contextTokens}`;
  const response = await fetch(`${ollamaOrigin(routerUrl)}/api/create`, {
    method: "POST",
    body: JSON.stringify({ model: name, from: baseModel, parameters: { num_ctx: contextTokens }, stream: false }),
  });
  if (!response.ok) throw new Error(`Could not derive ${name}: HTTP ${response.status} ${await response.text()}`);
  return name;
}

export async function preflight(routerUrl, apiKey, model) {
  const response = await fetch(`${routerUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, messages: [{ role: "user", content: "Say ok." }], stream: true, stream_options: { include_usage: true }, max_tokens: 4 }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Preflight call failed: HTTP ${response.status} ${text.slice(0, 300)}`);
  return { usageReported: /"prompt_tokens":\s*\d+/.test(text), contextTokens: await loadedContext(routerUrl, model) };
}

async function loadedContext(routerUrl, model) {
  try {
    const response = await fetch(`${ollamaOrigin(routerUrl)}/api/ps`);
    const { models } = await response.json();
    return models.find((m) => m.name === model)?.context_length || null;
  } catch {
    return null;
  }
}
