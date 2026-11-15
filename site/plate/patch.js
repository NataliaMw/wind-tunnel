export function proofLines(diff, context = 1) {
  const keep = new Array(diff.length).fill(false);
  diff.forEach((line, index) => {
    if (line.type === "same") return;
    for (let j = Math.max(0, index - context); j <= Math.min(diff.length - 1, index + context); j++) keep[j] = true;
  });
  const out = [];
  let gap = false;
  diff.forEach((line, index) => {
    if (!keep[index]) {
      gap = true;
      return;
    }
    if (gap && out.length) out.push({ type: "gap", text: "" });
    gap = false;
    out.push({ type: line.type, text: line.text });
  });
  return out;
}
