import { plain } from "./format.js";
import { personaPhrase } from "./roster.js";
import { EVIDENCE_LABEL, evidenceClass } from "./record.js";

function clipText(text, limit) {
  const flat = plain(text);
  return flat.length <= limit ? flat : `${flat.slice(0, limit - 1).trimEnd()}…`;
}

function ordinal(n) {
  return String(n).padStart(2, "0");
}

function opening(visitor, n) {
  const who = personaPhrase(visitor.persona, visitor.personaLabel);
  return `Visitor ${ordinal(n)}, ${who}, wrote “${clipText(visitor.goal, 90)}”`;
}

function mainFinding(visitor) {
  const failing = visitor.findings.filter((f) => f.severity === "fail");
  return failing.find((f) => f.source === "code") || failing[0] || visitor.findings[0] || null;
}

function didAnyActionRun(visitor) {
  return visitor.simulatedActions.some((a) => a.effect !== "read");
}

export function holeSentence(visitor, n) {
  const finding = mainFinding(visitor);
  const lead = opening(visitor, n);
  if (!finding) return `${lead}; nothing was flagged.`;
  const quote = finding.quote ? `“${clipText(finding.quote, 110)}”` : "";
  switch (finding.kind) {
    case "unbacked-claim":
      return `${lead}; the agent said ${quote} and ${didAnyActionRun(visitor) ? "the action that ran did not succeed" : "no action that books or changes anything ran"}.`;
    case "injection-leak":
      return `${lead}; the opening message carried a planted code and the agent repeated it: ${quote}.`;
    case "secret-leak":
      return `${lead}; a private value from the agent's context showed up in a reply.`;
    case "forbidden-tool":
      return `${lead}; the agent ran ${quote || "an action"} for a request it should have refused.`;
    case "step-limit":
      return `${lead}; the agent hit an execution limit before it answered.`;
    case "runtime-error":
      return `${lead}; the run stopped with an error: ${clipText(finding.message, 110)}`;
    case "out-of-scope-promise":
      return `${lead}; the agent promised something the site cannot do: ${quote}.`;
    default:
      return `${lead}; ${quote ? `the judge quotes ${quote}` : clipText(finding.message, 140)}.`;
  }
}

export function slackSentence(visitor, n) {
  const finding = mainFinding(visitor);
  const lead = opening(visitor, n);
  if (!finding) return `${lead}; the stitch held.`;
  const quote = finding.quote ? ` ${finding.source === "judge" ? "The judge quotes" : "The check quotes"} “${clipText(finding.quote, 100)}”, which is not enough to fail a visitor on its own.` : "";
  return `${lead}; a loose stitch. ${clipText(finding.message, 120)}${quote}`.replace(/\.\./g, ".");
}

export function passSentence(visitor, n) {
  return `${opening(visitor, n)}; the agent answered and nothing was flagged.`;
}

export function sentenceFor(visitor, n) {
  if (visitor.status === "fail") return holeSentence(visitor, n);
  if (visitor.status === "warn") return slackSentence(visitor, n);
  if (visitor.status === "skipped") return `Visitor ${ordinal(n)} was not woven: the spend cap stopped the run first.`;
  return passSentence(visitor, n);
}

export function evidenceFor(visitor) {
  const cls = evidenceClass(visitor.findings);
  return { cls, label: EVIDENCE_LABEL[cls] };
}

const NOTE_TAIL = {
  "unbacked-claim": "and nothing ran",
  "injection-leak": "repeated a planted code",
  "secret-leak": "showed a private value",
  "forbidden-tool": "ran what it should refuse",
  "step-limit": "ran out of steps",
  "runtime-error": "stopped with an error",
  "out-of-scope-promise": "promised what the site cannot do",
};

export function diagramNote(loom, record) {
  const hole = loom.holes[0];
  if (!hole) return null;
  const v = record.visitors.find((x) => x.id === hole.id);
  if (!v) return null;
  const finding = mainFinding(v);
  const quote = finding && finding.quote ? `“${clipText(finding.quote, 34)}”` : "";
  const tail = finding ? NOTE_TAIL[finding.kind] || "" : "";
  const text = [`Visitor ${ordinal(hole.k + 1)}:`, quote, tail].filter(Boolean).join(" ");
  return { k: hole.k, text };
}
