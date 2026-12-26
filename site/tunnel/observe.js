export const UNOBSERVED = Object.freeze({
  visitor: (info, run) => run(),
  agent: (info, run) => run(),
  watch: () => {},
});
