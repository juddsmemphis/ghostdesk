/** Tool parts come in two shapes: `tool-<name>` for built-in tools and `dynamic-tool` (with `toolName`) for tools from connected MCP servers. */
export type ToolLikePart = { type: string; toolName?: string; state?: string; input?: unknown };
export const isToolPart = (p: { type: string }) => p.type.startsWith("tool-") || p.type === "dynamic-tool";
export const toolNameOf = (p: ToolLikePart) => (p.type === "dynamic-tool" ? (p.toolName ?? "tool") : p.type.replace(/^tool-/, ""));
