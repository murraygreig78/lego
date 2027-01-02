# Set Check (working name)

Check a used building-brick set against its official parts list, and print what is there and what is missing.

Enter a set number, then count parts by hand with + and −, or photograph the pieces and say what each one is. Print a report when done. Counts and photos are saved in the browser, so a check can be finished over several sittings. Automatic part recognition comes next.

## Daily use

1. If the site was built with a Rebrickable key (see Deploy), there is nothing to set up. Otherwise open **Settings** and paste a key (free account at rebrickable.com, then Settings → API). A key saved in Settings stays in that browser and overrides the built-in one.
2. On the home screen, enter the set number from the box or manual (`75192` or `75192-1`).
3. Count parts by colour. Tap the count (for example `0/4`) to mark that part all found. **To find** shows what is still missing.
4. Or tap **Scan pieces one by one**. Move the camera over the pieces and tap one so it fits the square. The phone lists the closest parts by colour; once you confirm a piece it knows the scale and uses size too, so keep the phone at about the same height. Tap the right part and it is counted. **+1 more the same** counts identical pieces without scanning them again. If the part isn't listed, tap **Identify online** or pick it by colour.
5. Or tap **Photograph many at once** (experimental). Spread a batch of pieces on a plain matte mat in a colour none of them share, with no pieces touching, and take a photo from straight above. The app outlines each piece it finds; tap one, then pick the part from the list (closest colours first). To narrow it, tap a colour or type one: part of a word works, and grey finds gray. Each piece you assign adds one to that part's count. Mark shadows and crumbs as **Not a piece**. If one outline holds several touching pieces, tap **More than one piece**, choose how many and tap **Split**: the app looks for where they meet by shape or colour, and otherwise divides the outline evenly. **Join back** undoes a split. Deleting a photo takes its pieces off the count.
6. Open **Report** to print or save a PDF, or download the missing parts as a CSV to import into Rebrickable.

Spare parts are listed but never decide whether a set is complete.

Suggestions are worked out on the phone. Only **Identify online** sends a small picture of the tapped piece to [Brickognize](https://brickognize.com/), which needs a connection. Its [terms](https://brickognize.com/terms-of-service/) allow personal, non-commercial use and let it keep the pictures. A picture of a few kilobytes is kept with each counted piece in this browser.

Photos of many pieces are resized on the phone and kept in the browser's storage (IndexedDB). Nothing is uploaded. Piece finding is simple image processing, not recognition: pieces that touch are found as one until you split them, and pieces close to the mat's colour may be missed. You confirm every piece.

## Experiments

**Settings → Experiments** holds tests for the next version. They never change your sets or counts.

- **Finding pieces** runs a small AI model (SlimSAM) on a photo and shows what it outlines, with timings. The first run downloads up to about 40 MB: the AI runtime (from this site) and the model (from Hugging Face, 14 MB, or 21 MB on the graphics chip). The photo stays on the phone.
- **Shortlist accuracy** uses the pieces you've assigned as the right answers and checks where the right part lands when the set's parts are ranked by colour, colour corrected for the light, and colour plus size.

Each test has a **Copy results** button for sharing the outcome.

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
3. Optional: in **Settings → Secrets and variables → Actions**, add a repository secret named `REBRICKABLE_API_KEY` with your Rebrickable key. The deploy builds it into the app, so nobody has to paste a key. **It is then readable by anyone who views the site's JavaScript**: fine for testing, but move it to a server before the app is public.
4. Push to `main`, or run the **Deploy GitHub Pages** workflow by hand.
5. Open `https://<user>.github.io/<repo-name>/`. Data is per origin, so the live site starts empty.

For local development, put `VITE_REBRICKABLE_API_KEY=<key>` in `.env` (never committed), or paste a key in Settings.

Set pages (`/set/<number>`) are not pre-built. GitHub Pages serves `404.html` for them, which boots the app and shows the right page.

## Stack

SvelteKit (static adapter), Svelte 5, TypeScript, Tailwind CSS 4, Zod, Dexie (IndexedDB), Vitest.

## Data

Parts lists come from the [Rebrickable API](https://rebrickable.com/api/v3/docs/). Check its terms before any commercial use.
