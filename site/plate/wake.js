import { strandLabel } from "./labels.js";

export function chartColumns(declared, visitors) {
  const names = [];
  for (const name of declared) if (!names.includes(name)) names.push(name);
  for (const v of visitors) if (v.capability && !names.includes(v.capability)) names.push(v.capability);
  return names;
}

function cellKind(group) {
  if (group.length === 0) return "none";
  if (group.some((v) => v.status === "fail")) return "curl";
  if (group.some((v) => v.status === "warn")) return "remark";
  if (group.every((v) => v.status === "skipped")) return "untested";
  return "straight";
}

export function wakeChart(visitors, personas, declared) {
  const columns = chartColumns(declared, visitors);
  const rows = personas.map((p) => ({ id: p.id, label: p.label }));
  const cells = [];
  rows.forEach((row, r) => {
    columns.forEach((capability, c) => {
      const group = visitors.filter((v) => v.persona === row.id && v.capability === capability);
      cells.push({ row: r, col: c, persona: row.id, capability, visitors: group.map((v) => v.id), kind: cellKind(group), fails: group.filter((v) => v.status === "fail").length });
    });
  });
  const density = columns.map((capability) => {
    const tried = visitors.filter((v) => v.capability === capability && v.status !== "skipped");
    const fails = tried.filter((v) => v.status === "fail").length;
    return { capability, label: strandLabel(capability), fails, tried: tried.length, text: tried.length ? `${fails}/${tried.length}` : "0/0" };
  });
  return { rows, columns, cells, density, labels: columns.map(strandLabel) };
}
