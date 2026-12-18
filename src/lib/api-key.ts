import { getSavedApiKey } from './db';

/**
 * Key put into the build from the `REBRICKABLE_API_KEY` GitHub secret (see the Pages workflow).
 * This is a static site, so anything here is readable by anyone who opens the site's JavaScript.
 * Accepted for personal testing; replace with a server-side key before the app goes public.
 */
export const BUILT_IN_API_KEY: string = (import.meta.env.VITE_REBRICKABLE_API_KEY ?? '').trim();

/** A key saved in Settings wins, so a tester can use their own; otherwise the built-in key. */
export function chooseApiKey(saved: string, builtIn: string): string {
	return saved.trim() || builtIn.trim();
}

export async function resolveApiKey(): Promise<string> {
	return chooseApiKey(await getSavedApiKey(), BUILT_IN_API_KEY);
}
