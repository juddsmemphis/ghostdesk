export type ToolPart = {
  type: string;
  toolCallId: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: { id: string; approved?: boolean; isAutomatic?: boolean };
};

export function ToolCard({ part, respond }: { part: ToolPart; respond: (approvalId: string, approved: boolean) => void }) {
  const name = part.type.replace(/^tool-/, "");
  const asking = part.state === "approval-requested" && !part.approval?.isAutomatic && part.approval;
  const status =
    part.state === "output-denied" ? "Rejected" :
    part.state === "output-error" ? `Error: ${part.errorText}` :
    part.state === "output-available" ? `Done: ${typeof part.output === "string" ? part.output : JSON.stringify(part.output)}` :
    asking ? "Needs your approval" : "Running…";

  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${asking ? "border-amber-500/60 bg-amber-500/10" : "border-zinc-800 bg-zinc-900"}`}>
      <div className="flex items-center gap-2">
        <code className="font-mono text-xs text-indigo-300">{name}</code>
        <span className="text-xs text-zinc-400">{status}</span>
      </div>
      {part.input !== undefined && Object.keys(part.input as object).length > 0 && (
        <pre className="mt-1 overflow-x-auto text-xs text-zinc-300">{JSON.stringify(part.input, null, 2)}</pre>
      )}
      {asking && (
        <div className="mt-2 flex gap-2">
          <button onClick={() => respond(asking.id, true)} className="rounded bg-emerald-600 px-3 py-1 text-xs font-medium">Approve</button>
          <button onClick={() => respond(asking.id, false)} className="rounded bg-zinc-700 px-3 py-1 text-xs font-medium">Reject</button>
        </div>
      )}
    </div>
  );
}
