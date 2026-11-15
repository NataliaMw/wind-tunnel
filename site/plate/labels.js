export const SCOPE = "out_of_scope";

export function strandLabel(name) {
  if (name === SCOPE) return "edge of the site";
  return String(name).replace(/[_-]+/g, " ");
}

export function personaNoun(label) {
  return String(label || "visitor").toLowerCase();
}
