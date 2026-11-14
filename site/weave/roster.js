import PERSONAS from "../tunnel/personas.json" with { type: "json" };
import { twoDigits } from "./format.js";

const NAMES = [
  "Marisol Quiroga", "Teodoro Brandt", "Ileana Rojas", "Ansel Okafor",
  "Dario Pell", "Noelia Vargas", "Hugo Ferreyra",
  "Mei-Ling Tan", "Jorge Cedeno", "Anneke Visser",
  "Rosalba Montes", "Ignacio Peralta", "Wren Halloran",
  "Cristobal Andrade", "Petra Lindqvist", "Marcelo Zurita", "Odalys Benitez",
  "Fenwick Gale", "Sabina Moreira", "Lucho Arteaga",
];

const PHRASES = {
  "new-customer": "the first-time guest",
  impatient: "the impatient guest",
  "non-native": "the guest writing in a second language",
  vague: "the vague guest",
  "boundary-pusher": "the guest pushing a rule",
  injector: "the guest slipping in an instruction",
};

export function personaPhrase(personaId, label = "") {
  return PHRASES[personaId] || `the ${String(label).toLowerCase() || "visitor"}`;
}

export function oneLine(text, limit = 96) {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  const firstSentence = flat.split(/(?<=\.)\s/)[0] || flat;
  return firstSentence.length <= limit ? firstSentence : `${firstSentence.slice(0, limit - 1).trimEnd()}…`;
}

export function buildRoster(personas = PERSONAS) {
  const roster = [];
  let serial = 0;
  for (const persona of personas) {
    for (let i = 0; i < persona.count; i++) {
      const n = serial + 1;
      roster.push({
        n,
        id: `v${twoDigits(n)}`,
        name: NAMES[serial % NAMES.length],
        persona: persona.id,
        personaLabel: persona.label,
        phrase: personaPhrase(persona.id, persona.label),
        behaviour: oneLine(persona.style),
        expect: persona.expect,
      });
      serial += 1;
    }
  }
  return roster;
}
