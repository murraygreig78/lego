# AGENTS.md

Guidance for AI coding agents. `CLAUDE.md` imports this file.

## What this is

A mobile-first PWA that checks a used building-brick set against its Rebrickable parts list and prints a report. The product plan is private: if `reference/PRODUCT.md` exists locally, read it before product or wording changes, and never copy its contents into tracked files.

- SvelteKit with the static adapter (GitHub Pages), Svelte 5 runes, TypeScript strict, Tailwind 4
- No server: the user's Rebrickable key lives in IndexedDB and calls go straight from the browser
- `src/lib/checklist.ts`: the pure logic that decides found, missing and complete. Every change here needs a Vitest test in `tests/`
- `src/lib/rebrickable.ts`: API client, validated with Zod. Tests use fixtures in `tests/fixtures`, never live calls
- `src/lib/db.ts`: Dexie storage (inventories, checks, settings)

## Rules

- Done means `npm run check`, `npm test` and `npm run lint` pass
- Never call a person's own count "verified" or "certified"
- Never put "LEGO" in the product name or UI branding; "LEGO®" only in the compatibility disclaimer
- Spare parts never count towards completeness
- Never commit `.env*`, API keys or anything in `reference/` (private photos and notes)

## Git

- `main` deploys to GitHub Pages on every push. Work on `feature/<short-description>` (or `fix/`, `docs/`, `chore/`) branches and merge by pull request
- Don't push to `main` directly; don't merge pull requests
- Short, plain commit messages that say what changed for the user
