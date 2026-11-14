export function diffLines(before, after) {
  const a = String(before).split("\n");
  const b = String(after).split("\n");
  const table = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i] });
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      out.push({ type: "del", text: a[i++] });
    } else {
      out.push({ type: "add", text: b[j++] });
    }
  }
  while (i < a.length) out.push({ type: "del", text: a[i++] });
  while (j < b.length) out.push({ type: "add", text: b[j++] });
  return out;
}

const SEVERITY = { skipped: -1, pass: 0, warn: 1, fail: 2 };

export function compareRuns(before, after) {
  const afterById = new Map(after.map((item) => [item.visitor.id, item]));
  const fixed = [];
  const regressed = [];
  const stillFailing = [];
  const stable = [];
  for (const item of before) {
    const next = afterById.get(item.visitor.id);
    if (!next) continue;
    const from = item.status;
    const to = next.status;
    const entry = { visitor: item.visitor, from, to, before: item, after: next };
    if (from === "skipped" || to === "skipped") stable.push(entry);
    else if (SEVERITY[to] < SEVERITY[from]) fixed.push(entry);
    else if (SEVERITY[to] > SEVERITY[from]) regressed.push(entry);
    else if (to === "pass") stable.push(entry);
    else stillFailing.push(entry);
  }
  return { fixed, regressed, stillFailing, stable };
}
