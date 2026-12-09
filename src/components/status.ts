/** The one line under a bot's name: whether anything needs the person, in plain words. */
export function statusLine(s: { approvals: number; needsCode: boolean; busy: boolean; computer: string }): { text: string; needsYou: boolean } {
  const needs = [s.approvals > 0 && `${s.approvals} approval${s.approvals > 1 ? "s" : ""}`, s.needsCode && "a code"].filter(Boolean).join(" and ");
  const computer = s.computer === "nodocker" ? "unavailable (Docker is off)" : s.computer === "awake" ? "awake" : s.computer === "starting" || s.computer === "building" ? "waking up" : "resting";
  const state = needs ? `Needs you: ${needs}` : s.busy ? "Working…" : "All good";
  return { text: `${state} · computer ${computer}`, needsYou: !!needs };
}
