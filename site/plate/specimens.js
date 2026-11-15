export const DEMO_PATH = "demo/guesthouse-flawed/agent-manifest.json";

const FLAWS = {
  [DEMO_PATH]: "the rule on what the site cannot do taken out",
};

export function flawOf(manifestPath) {
  return FLAWS[manifestPath] || "";
}

export function isDemo(url, base) {
  try {
    return new URL(url, base).href === new URL(DEMO_PATH, base).href;
  } catch {
    return false;
  }
}
