const LIMIT = 8000;

export function cut(text, limit = LIMIT) {
  const value = String(text ?? "");
  return value.length > limit ? `${value.slice(0, limit)} [cut ${value.length - limit} chars]` : value;
}

function parsedArguments(text) {
  try {
    return JSON.parse(text);
  } catch {
    return cut(text);
  }
}

function toolCallPart(call) {
  return { type: "tool_call", id: call.id, name: call.function?.name, arguments: parsedArguments(call.function?.arguments || "{}") };
}

function toParts(message) {
  if (message.role === "tool") {
    return [{ type: "tool_call_response", id: message.tool_call_id, name: message.name, content: cut(message.content) }];
  }
  const parts = message.content ? [{ type: "text", content: cut(message.content) }] : [];
  return parts.concat((message.tool_calls || []).map(toolCallPart));
}

export function inputMessages(messages) {
  return messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, parts: toParts(m) }));
}

export function systemInstructions(messages) {
  return cut(messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n"));
}

export function outputMessages(content, toolCalls = []) {
  return [{ role: "assistant", parts: toParts({ role: "assistant", content, tool_calls: toolCalls }) }];
}

export function textMessage(role, text) {
  return [{ role, parts: [{ type: "text", content: cut(text) }] }];
}

export function toolDefinitions(tools = []) {
  return tools.map((t) => ({ name: t.function.name, description: t.function.description, parameters: t.function.parameters }));
}

export function invalidArgumentCalls(toolCalls) {
  return toolCalls.filter((call) => typeof parsedArguments(call.function.arguments) !== "object").length;
}
