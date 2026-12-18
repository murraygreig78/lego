# Set Check (working name)

Check a used building-brick set against its official parts list, and print what is there and what is missing.

Version 0.1: enter a set number, count parts by hand with + and −, and print a report. Counts are saved in the browser, so a check can be finished over several sittings. Photo recognition comes next.

## Daily use

1. Open **Settings** and paste your Rebrickable API key (free account at rebrickable.com, then Settings → API). It is stored only in this browser.
2. On the home screen, enter the set number from the box or manual (`75192` or `75192-1`).
3. Count parts by colour. Tap the count (for example `0/4`) to mark that part all found. **To find** shows what is still missing.
4. Open **Report** to print or save a PDF, or download the missing parts as a CSV to import into Rebrickable.

Spare parts are listed but never decide whether a set is complete.

## Develop

```sh
npm install
npm run dev
```

```sh
npm run check   # types
npm test        # unit tests (Vitest)
npm run lint    # Prettier and ESLint
npm run build
```

Done means `check`, `test` and `lint` pass.

## Deploy (GitHub Pages)

The workflow in `.github/workflows/pages.yml` runs the checks and tests, then builds with `BASE_PATH=/<repo-name>` and publishes on every push to `main`.

1. Create an empty GitHub repository (for example `lego`) and push this one to it.
2. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Push to `main`, or run the **Deploy GitHub Pages** workflow by hand.
4. Open `https://<user>.github.io/<repo-name>/` and add your API key in Settings. Data is per origin, so the live site starts empty.

Set pages (`/set/<number>`) are not pre-built. GitHub Pages serves `404.html` for them, which boots the app and shows the right page.

## Stack

SvelteKit (static adapter), Svelte 5, TypeScript, Tailwind CSS 4, Zod, Dexie (IndexedDB), Vitest.

## Data

Parts lists come from the [Rebrickable API](https://rebrickable.com/api/v3/docs/). Check its terms before any commercial use.
