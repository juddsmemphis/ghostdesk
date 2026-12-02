// Runs once when the server starts: background jobs (routine scheduler, Telegram approvals) live here.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  (await import("./server/scheduler")).startScheduler();
  (await import("./server/telegram-bridge")).startTelegram();
  (await import("./server/digest")).syncDigest();
}
