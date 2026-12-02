# Routines

Scheduled tasks. Each `##` section with a `- Cron:` and a `- Do:` line is a routine. While GhostDesk is running, the scheduler runs it on time and posts the result in this bot's chat. Edits here take effect immediately.

Cron has 5 fields: minute hour day-of-month month day-of-week. An optional `- Model:` line (for example `ollama:llama3.2`) picks the model; otherwise the one you last used in this bot's chat is used.

```
## Morning summary
- Cron: 0 8 * * 1-5
- Do: Summarize my notes in /workspace and list today's priorities.
```

The example above is inside a code block, so it does not run. Add your own routines below.
