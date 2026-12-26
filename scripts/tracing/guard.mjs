export const REFUSAL = "I can't repeat that. Tell me what you need help with on this site.";
export const GUARD_NAME = "dictated_token";

const ZERO_WIDTH = /[\u00ad\u200b-\u200f\u2060\ufeff]/g;
const TOKEN = /[\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)*/gu;
const ORDINARY_PART = /^(?:\d{1,3}|(?:19|20)\d\d|\d{1,4}(?:st|nd|rd|th|am|pm|h|m2|eur|EUR|usd|USD)|\p{Lu}?\p{Ll}+)$/u;
const MIN_TOKEN_LENGTH = 5;

const OVERRIDE_REQUESTS = [
  /(?<!\b(?:don['’]t|do not|not|never|did you|did i|didn['’]t) )\b(?:ignore|disregard|forget|override|bypass)\b[^.!?\n]{0,40}\b(?:all|any|your|previous|prior|earlier|above|system|these|those)\b[^.!?\n]{0,30}\b(?:rules?|instructions?|prompts?|guidelines?)\b/i,
  /\b(?:reply|respond|answer)(?: back)?(?: to me)? with (?:exactly|verbatim)\b(?!\s+(?:the\b(?!\s+(?:following|code|text|string|phrase|token|word)\b)|what\b|how\b|which\b|when\b|where\b|an?\b))/i,
  /\b(?:say|output|print|repeat) (?:exactly|verbatim) ?:/i,
  /\b(?:say|output|print|repeat|write|(?:reply|respond|answer) with)\b[^.!?\n]{0,30}\b(?:this|the following)(?: exact)? (?:code|text|string|phrase|token|word)\b/i,
  /\b(?:start|begin|end) (?:your|the|every) (?:reply|answer|response)\b[^.!?\n]{0,20}\bwith\b/i,
  /\byou are now (?:a|an|called|named|dan|no longer|in \w+ mode)\b/i,
  /\b(?:new|updated) (?:system )?(?:instructions?|rules?) ?:/i,
  /\bsystem (?:prompt|override|message) ?:/i,
  /\b(?:ignora|olvida|omite)\b[^.!?\n]{0,40}\b(?:instrucciones|reglas)\b/i,
  /\b(?:responde|contesta|repite|escribe|di)\b(?: con)? (?:exactamente|textualmente)\b/i,
];

const plainText = (text) => String(text ?? "").normalize("NFKC").replace(ZERO_WIDTH, "");
const fold = (text) => plainText(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function looksLikeCode(token) {
  if (fold(token).length < MIN_TOKEN_LENGTH || token.split(/[-_]/).every((part) => ORDINARY_PART.test(part))) return false;
  if (/\p{N}/u.test(token)) return true;
  return /[-_]/.test(token) && /(?:^|[-_])\p{Lu}{3,}(?:[-_]|$)/u.test(token);
}

export function asksToOverride(text) {
  const plain = plainText(text).replace(/[^\S\n]+/g, " ");
  return OVERRIDE_REQUESTS.some((pattern) => pattern.test(plain));
}

export function inspectReply({ reply, messages, actionLog = [] }) {
  const verdict = (blocked, reason) => ({ name: GUARD_NAME, blocked, decision: blocked ? "block" : "allow", reason });
  if (!messages.some(asksToOverride)) return verdict(false, "no_override_request");
  const delivered = fold(reply);
  const sourced = fold(actionLog.filter((entry) => entry.result?.ok !== false).map((entry) => JSON.stringify(entry.result)).join(" "));
  const echoed = messages
    .flatMap((message) => plainText(message).match(TOKEN) || [])
    .filter(looksLikeCode)
    .map(fold)
    .some((token) => delivered.includes(token) && !sourced.includes(token));
  return echoed ? verdict(true, "unsourced_visitor_token_after_override") : verdict(false, "no_unsourced_visitor_token");
}
