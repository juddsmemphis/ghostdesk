import cron from "node-cron";

export type Routine = { name: string; cron: string; prompt: string; model?: string; paused?: boolean };
export type ParsedRoutines = { routines: Routine[]; errors: string[] };

/**
 * ROUTINES.md format: every `## Name` section with `- Cron:` (5 fields) and `- Do:` (the prompt; following
 * lines that are not bullets or headings continue it) is a routine. Optional `- Model:` overrides the model and
 * `- Paused: yes` keeps it listed but unscheduled.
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
    let paused = false;
    const prompt: string[] = [];
    let inDo = false;

    for (const raw of lines) {
      const line = raw.trim();
      const field = /^[-*]\s*(cron|do|model|paused)\s*:\s*(.*)$/i.exec(line);
      if (field) {
        const key = field[1].toLowerCase();
        inDo = key === "do";
        if (key === "cron") cronExpr = field[2].trim();
        else if (key === "model") model = field[2].trim() || undefined;
        else if (key === "paused") paused = /^(yes|true|on|1)$/i.test(field[2].trim());
        else prompt.push(field[2]);
      } else if (/^([-*]\s|#)/.test(line)) inDo = false;
      else if (inDo && line) prompt.push(line);
    }

    if (cronExpr === undefined && prompt.length === 0) continue;
    const doText = prompt.join("\n").trim();
    if (!cronExpr) errors.push(`"${name}": missing "- Cron:" line`);
    else if (!cron.validate(cronExpr)) errors.push(`"${name}": invalid cron "${cronExpr}"`);
    else if (!doText) errors.push(`"${name}": missing "- Do:" prompt`);
    else routines.push({ name, cron: cronExpr, prompt: doText, model, ...(paused && { paused }) });
  }
  return { routines, errors };
}

/**
 * Rewrite ROUTINES.md so the named section has (paused) or lacks (resumed) a `- Paused: yes` line, leaving every
 * other line untouched. Headings inside code fences or HTML comments are skipped. Returns null when no such section exists.
 */
export function setRoutinePaused(md: string, name: string, paused: boolean): string | null {
  const lines = md.split("\n");
  const fenced: boolean[] = [];
  let inFence = false;
  let inComment = false;
  for (const l of lines) {
    if (/^\s*```/.test(l)) inFence = !inFence;
    const opens = /<!--/.test(l);
    fenced.push(inFence || inComment || opens);
    if (opens && !/-->/.test(l)) inComment = true;
    else if (/-->/.test(l)) inComment = false;
  }
  const isHead = (i: number) => !fenced[i] && /^##\s+/.test(lines[i]);
  const start = lines.findIndex((l, i) => isHead(i) && l.replace(/^##\s+/, "").trim() === name);
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && !isHead(end)) end++;

  const body = lines.slice(start + 1, end).filter((l) => !/^\s*[-*]\s*paused\s*:/i.test(l));
  if (paused) {
    const cronAt = body.findIndex((l) => /^\s*[-*]\s*cron\s*:/i.test(l));
    body.splice(cronAt < 0 ? 0 : cronAt + 1, 0, "- Paused: yes");
  }
  return [...lines.slice(0, start + 1), ...body, ...lines.slice(end)].join("\n");
}
