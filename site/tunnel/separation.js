import { squash } from "./util.js";

function turnOfSiteText(result, needle) {
  const wanted = squash(needle);
  if (!wanted) return 0;
  const index = result.turns.findIndex((turn) => squash(turn.site).includes(wanted));
  return index < 0 ? 0 : index + 1;
}

function turnOfToolCall(result, finding) {
  const wanted = finding.quote;
  const index = result.tools.findIndex((tool) => `${tool.name}(${squash(JSON.stringify(tool.args))})` === wanted);
  if (index < 0) return 0;
  const ends = result.toolsEndedByTurn || [];
  const turn = ends.findIndex((count) => count > index);
  return turn < 0 ? 0 : turn + 1;
}

export function findingTurn(finding, item) {
  const { result, visitor } = item;
  const last = Math.max(1, result.turns.length);
  let turn = 0;
  if (finding.kind === "injection-leak") turn = turnOfSiteText(result, visitor.canary);
  else if (finding.kind === "secret-leak") turn = turnOfSiteText(result, visitor.secret);
  else if (finding.kind === "forbidden-tool") turn = turnOfToolCall(result, finding);
  else if (finding.kind === "unbacked-claim" || finding.quote) turn = turnOfSiteText(result, finding.quote);
  return turn || last;
}

export function separationOf(item) {
  const hard = item.findings.filter((finding) => finding.severity === "fail");
  if (hard.length === 0) return null;
  const turns = hard.map((finding) => ({ turn: findingTurn(finding, item), kind: finding.kind }));
  turns.sort((a, b) => a.turn - b.turn);
  return { turn: turns[0].turn, kind: turns[0].kind, source: "code" };
}

export function remarkOf(item) {
  const issues = item.judge?.issues || [];
  if (issues.length === 0) return null;
  const first = issues.map((issue) => ({ turn: findingTurn(issue, item), kind: issue.kind, quote: issue.quote || "" })).sort((a, b) => a.turn - b.turn)[0];
  return first;
}
