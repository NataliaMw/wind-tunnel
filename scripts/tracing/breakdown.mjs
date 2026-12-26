export const SOURCES = ["system_instructions", "tool_schemas", "conversation", "tool_results"];

function sourceChars(body) {
  const chars = { system_instructions: 0, tool_schemas: 0, conversation: 0, tool_results: 0 };
  if (body.tools?.length) chars.tool_schemas = JSON.stringify(body.tools).length;
  for (const message of body.messages || []) {
    const length = JSON.stringify(message).length;
    if (message.role === "system") chars.system_instructions += length;
    else if (message.role === "tool") chars.tool_results += length;
    else chars.conversation += length;
  }
  return chars;
}

function scaleToTotal(chars, total) {
  const sum = SOURCES.reduce((n, key) => n + chars[key], 0) || 1;
  const exact = SOURCES.map((key) => ({ key, value: (chars[key] / sum) * total }));
  const shares = Object.fromEntries(exact.map(({ key, value }) => [key, Math.floor(value)]));
  let left = total - SOURCES.reduce((n, key) => n + shares[key], 0);
  for (const { key } of [...exact].sort((a, b) => (b.value % 1) - (a.value % 1))) {
    if (left <= 0) break;
    shares[key] += 1;
    left -= 1;
  }
  return shares;
}

export function estimateShares(body, realTotal) {
  const chars = sourceChars(body);
  const total = realTotal ?? Math.ceil(SOURCES.reduce((n, key) => n + chars[key], 0) / 4);
  return scaleToTotal(chars, total);
}

export function parseContextRejection(text) {
  const match = String(text).match(/request \((\d+) tokens\) exceeds the available context size \((\d+) tokens\)/);
  return match ? { promptTokens: Number(match[1]), contextTokens: Number(match[2]) } : null;
}
