# GhostDesk: rules for AI coding sessions

## Tests never touch real data (strict)

- Automated tests MUST use isolated directories created under `os.tmpdir()` (`fs.mkdtempSync(path.join(os.tmpdir(), "ghostdesk-"))`).
- Tests MUST NEVER read, write, delete or clean up `./bots` or `./data`. Those hold the user's real bots, memory, chat history and database.
- Every test file starts with `import "./test-env"` (it points `BOTS_DIR` and `DATABASE_PATH` at temp dirs and throws if either resolves inside the repo). Do not bypass it.
- Do not `rm -rf` `bots/`, `data/` or `.env` as cleanup after manual testing either. Only remove files you created yourself, by exact path.
- Manual or Docker experiments use a throwaway bot id (for example `scratch-1`) and delete only that bot's folder and container.

## Basics

- `npm run dev`, `npm run build`, `npm run typecheck`, `npm test` must all pass before a slice is called done.
- Never print `.env`. Never commit `bots/`, `data/` or `*.db`.
