export function makeClock(startIso = "2026-09-25T10:00:00Z") {
  let t = Date.parse(startIso);
  return {
    now: () => t,
    advance: (ms: number) => { t += ms; },
    sleep: async (ms: number) => { t += ms; },
  };
}
