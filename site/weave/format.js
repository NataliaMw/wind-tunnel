export function fmtDecimal(value, places = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0." + "0".repeat(places);
  return number.toFixed(places);
}

export function fmtUsd(value) {
  const number = Number(value);
  const safe = Number.isFinite(number) ? number : 0;
  return `$${safe.toFixed(safe < 0.1 ? 3 : 2)}`;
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
