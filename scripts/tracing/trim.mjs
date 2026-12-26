const WIDGET_TOOL = "render_cruse";
const WIDGET_RULES = /PRESENTATION: [\s\S]*?- html:[^\n]*\n/;
const WIDGET_CONTEXT = /CRUSE invocation context \(takes precedence[\s\S]*?Never invent data to fill a chart or report\./;

const firstSentence = (text) => String(text).split(/(?<=[.!?])\s+/)[0];

function withoutWidgets(body) {
  return {
    ...body,
    tools: body.tools.filter((t) => t.function.name !== WIDGET_TOOL),
    messages: body.messages.map((m) =>
      m.role === "system" ? { ...m, content: m.content.replace(WIDGET_RULES, "PRESENTATION: Reply in short Markdown.\n").replace(WIDGET_CONTEXT, "") } : m),
  };
}

function shortSchema(schema) {
  if (Array.isArray(schema)) return schema.map(shortSchema);
  if (!schema || typeof schema !== "object") return schema;
  return Object.fromEntries(Object.entries(schema).map(([key, value]) =>
    [key, key === "description" && typeof value === "string" ? firstSentence(value) : shortSchema(value)]));
}

function withShortDescriptions(body) {
  return { ...body, tools: shortSchema(body.tools) };
}

export const TRIMS = { widgets: withoutWidgets, descriptions: withShortDescriptions };

export function trimRequest(body, names) {
  if (!names.length || !body.tools?.length) return { body, removedChars: 0 };
  const trimmed = names.reduce((current, name) => TRIMS[name](current), body);
  return { body: trimmed, removedChars: JSON.stringify(body).length - JSON.stringify(trimmed).length };
}
