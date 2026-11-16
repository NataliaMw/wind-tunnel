export function fmtDecimal(value, places = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0." + "0".repeat(places);
  return number.toFixed(places);
}

export function fmtUsd(value) {
  const number = Number(value);
  const safe = Number.isFinite(number) ? number : 0;
  return `$${safe.toFixed(3)}`;
}

export function fmtCount(value) {
  const number = Math.trunc(Number(value));
  return String(Number.isFinite(number) ? number : 0);
}

export function plain(value, fallback = "") {
  if (value === null || value === undefined) return fallback;
  const text = String(value).replace(/\s+/g, " ").trim();
  if (/^(null|undefined|NaN)$/i.test(text)) return fallback;
  return text;
}

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function twoDigits(n) {
  return String(n).padStart(2, "0");
}

export function shortHash(hash, length = 8) {
  return plain(hash).slice(0, length);
}

export function dateOnly(iso) {
  return plain(iso).slice(0, 10);
}

export function parseMoney(text, fallback = 1) {
  const cleaned = String(text ?? "").trim().replace(/\s+/g, "").replace(",", ".");
  const number = Number(cleaned);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

export function spendLine(spend) {
  if (!spend || !spend.calls) return "";
  const estimated = spend.estimatedCalls ? `, ${fmtCount(spend.estimatedCalls)} of ${fmtCount(spend.calls)} calls estimated` : "";
  return `${fmtUsd(spend.costUsd)} of ${fmtUsd(spend.maxUsd)}, ${fmtCount(spend.totalTokens)} tokens${estimated}`;
}

export function turnWord(turn) {
  return Number.isFinite(turn) && turn > 0 ? `turn ${fmtCount(turn)}` : "none";
}

export function shortBrand(brand, fallback = "Agent under test") {
  const name = plain(brand).replace(/\s*\([^)]*\)\s*$/, "").trim();
  return name || fallback;
}
