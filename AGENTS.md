# AGENTS.md

Guidance for AI coding agents. `CLAUDE.md` imports this file.

## What this is

A mobile-first PWA that checks a used building-brick set against its Rebrickable parts list and prints a report. The product plan is private: if `reference/PRODUCT.md` exists locally, read it before product or wording changes, and never copy its contents into tracked files.

- SvelteKit with the static adapter (GitHub Pages), Svelte 5 runes, TypeScript strict, Tailwind 4
- No server: calls go straight from the browser to Rebrickable. The key comes from Settings (IndexedDB) or, failing that, `VITE_REBRICKABLE_API_KEY` built in from the `REBRICKABLE_API_KEY` GitHub secret. A built-in key is public; it must move to a server before the app is opened to strangers
- `src/lib/checklist.ts`: the pure logic that decides found, missing and complete. Every change here needs a Vitest test in `tests/`
- `src/lib/rebrickable.ts`: API client, validated with Zod. Tests use fixtures in `tests/fixtures`, never live calls
- `src/lib/db.ts`: Dexie storage (inventories, checks, settings, photos). Changes to a photo's pieces and to counts are saved together in one transaction
- `src/lib/detect.ts`: finds pieces on a plain mat (mat colour from the edges, mask, clean-up, connected regions). Pure; tests build synthetic images, never real photos
- `src/lib/split.ts`: splits a region the user says holds several pieces, by shape (erode until it separates, then grow back) or by colour (k-means); null when neither works, and the screen divides the outline evenly. Pure; tested on synthetic images
- `src/lib/photos.ts`: assigning photographed pieces to checklist rows. Counts stay the single source of truth: assigning adds one, undoing takes one off
- `src/lib/image.ts`: browser-only photo resizing (stored at 2000px, analysed at 640px)
- Experiments (`src/routes/lab/`, reached from Settings): test pages for the next version, which never change sets or counts
  - `src/lib/measure.ts`: part footprints from names (studs, 8 mm each), tightest rotated rectangle, photo scale and colour balance fitted to the set, combined colour and size shortlist. `src/lib/shortlist-test.ts` scores rankings against the user's own assignments
  - `src/lib/segment.ts` and `src/lib/masks.ts`: SlimSAM segmentation via `@huggingface/transformers`, loaded only on the experiment page (dynamic import). The model downloads from Hugging Face; the library is passed in so Node checks run the same code. Mask cleanup is pure and tested
- Scan one by one (`src/routes/set/[setNum]/scan/`) is the main way to count: live camera, tap a piece, confirm the part. `src/lib/camera.ts` cuts out the aimed square; `src/lib/scan-shortlist.ts` ranks the set's parts by colour and size on the phone. Size needs a scale, which comes from the last confirmed piece. Only when the user taps **Identify online** does `src/lib/brickognize.ts` send the square to Brickognize: keep it that way, and keep the notice on the screen. Brickognize's terms allow personal, non-commercial use only and let it keep uploaded pictures: get its permission before charging for anything that uses it
- Each scan saves where the right part was in both lists (`outcome`); Experiments shows the totals. Check ranking changes against real photos, not drawn shapes
- Whole photos (`Photograph many at once`) never leave the device. Sending them anywhere (a recognition API, a server) needs a privacy note in the app first

## Design

Industrial Swiss, matching the fitness app's default theme. Tokens and shared classes are in `src/routes/layout.css`.

- Use the semantic colours (`ink`, `panel`, `line`, `line-strong`, `body`, `soft`, `muted`, `accent`, `accent-ink`, `accent-wash`), not Tailwind's palette
- One accent, International Orange (`accent`), for primary actions, progress and done states. No second accent colour
- Shared classes: `label` (small uppercase section label), `card`, `btn-primary`, `btn-secondary`, `field`
- Inter (self-hosted), numbers in `font-mono`, small radii, no shadows, hairline borders
- Icons: line icons on a 24px grid with a 1.8 stroke (`src/lib/components/Icon.svelte`)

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
