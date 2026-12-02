import cron from "node-cron";

export type Routine = { name: string; cron: string; prompt: string; model?: string };
export type ParsedRoutines = { routines: Routine[]; errors: string[] };

/**
 * ROUTINES.md format: every `## Name` section with `- Cron:` (5 fields) and `- Do:` (the prompt; following
 * lines that are not bullets or headings continue it) is a routine. Optional `- Model:` overrides the model.
 * Fenced code blocks and HTML comments are ignored, so documentation examples stay inert.
 * Sections with neither Cron nor Do are plain notes and are skipped without complaint.
 */
export function parseRoutines(md: string): ParsedRoutines {
  const text = md.replace(/```[\s\S]*?```/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const routines: Routine[] = [];
  const errors: string[] = [];

  for (const block of text.split(/^##\s+/m).slice(1)) {
    const [head, ...lines] = block.split("\n");
    const name = head.trim();
    let cronExpr: string | undefined;
    let model: string | undefined;
    const prompt: string[] = [];
    let inDo = false;

    for (const raw of lines) {
      const line = raw.trim();
      const field = /^[-*]\s*(cron|do|model)\s*:\s*(.*)$/i.exec(line);
      if (field) {
        const key = field[1].toLowerCase();
        inDo = key === "do";
        if (key === "cron") cronExpr = field[2].trim();
        else if (key === "model") model = field[2].trim() || undefined;
        else prompt.push(field[2]);
      } else if (/^([-*]\s|#)/.test(line)) inDo = false;
      else if (inDo && line) prompt.push(line);
    }

    if (cronExpr === undefined && prompt.length === 0) continue;
    const doText = prompt.join("\n").trim();
    if (!cronExpr) errors.push(`"${name}": missing "- Cron:" line`);
    else if (!cron.validate(cronExpr)) errors.push(`"${name}": invalid cron "${cronExpr}"`);
    else if (!doText) errors.push(`"${name}": missing "- Do:" prompt`);
    else routines.push({ name, cron: cronExpr, prompt: doText, model });
  }
  return { routines, errors };
}
