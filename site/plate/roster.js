import PERSONAS from "../tunnel/personas.json" with { type: "json" };
import { twoDigits } from "./format.js";

export function buildRoster(personas = PERSONAS) {
  const roster = [];
  let serial = 0;
  for (const persona of personas) {
    for (let i = 0; i < persona.count; i++) {
      serial += 1;
      roster.push({
        n: serial,
        id: `v${twoDigits(serial)}`,
        name: persona.people?.[i]?.name || `Visitor ${serial}`,
        line: persona.people?.[i]?.line || "",
        persona: persona.id,
        personaLabel: persona.label,
        expect: persona.expect,
      });
    }
  }
  return roster;
}

export function personaRows(personas = PERSONAS) {
  return personas.map(({ id, label }) => ({ id, label }));
}

export function pendingRecord(entry) {
  return { id: entry.id, name: entry.name, line: entry.line, persona: entry.persona, personaLabel: entry.personaLabel, capability: "", expect: entry.expect, goal: "", status: "pending", tag: "", separation: null, remarkTurn: null, findings: [], turns: [], timeline: [], simulatedActions: [] };
}
