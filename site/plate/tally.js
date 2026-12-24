import { countShown, isUntested } from "./record.js";

export const FULL_CROWD = 20;

export function tallyOf(first, second) {
  const secondDone = !!second && second.visitors.length === FULL_CROWD;
  const record = secondDone ? second : first;
  if (!record || !record.visitors.length) return { empty: true, figure: "", total: "", text: "Nothing has run yet.", detail: "" };
  const failed = countShown(record.visitors).fail;
  const total = record.visitors.length;
  const partial = total < FULL_CROWD;
  const untested = record.visitors.filter(isUntested).length;
  const details = [];
  if (untested) details.push(`${untested} not tested, the run stopped with an error`);
  if (secondDone) details.push(`${countShown(first.visitors).fail} came apart on the first pass`);
  return {
    empty: false,
    figure: String(failed),
    total: partial ? `of ${total} so far` : `of ${total}`,
    text: secondDone ? "came apart on the second pass" : "came apart",
    detail: details.join("; "),
  };
}

export function tallyHtml(tally) {
  if (tally.empty) return `<p class="tally-empty">${tally.text}</p>`;
  const detail = tally.detail ? `<span class="tally-detail">${tally.detail}</span>` : "";
  return `<p class="tally"><span class="tally-n">${tally.figure}</span><span class="tally-of">${tally.total}</span><span class="tally-text">${tally.text}</span>${detail}</p>`;
}
