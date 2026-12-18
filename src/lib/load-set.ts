import type { InventoryLine, SetInfo } from './checklist';
import { resolveApiKey } from './api-key';
import { getInventory, saveInventory } from './db';
import { fetchSetInventory } from './rebrickable';

/** Returns a set's inventory from the browser cache, fetching it from Rebrickable the first time. */
export async function loadSet(
	setNum: string,
	{ refresh = false } = {}
): Promise<{ set: SetInfo; lines: InventoryLine[]; fetchedAt: string }> {
	if (!refresh) {
		const cached = await getInventory(setNum);
		if (cached) return cached;
	}
	const apiKey = await resolveApiKey();
	if (!apiKey) throw new Error('No Rebrickable API key: add one in Settings.');
	const { set, lines } = await fetchSetInventory(setNum, apiKey);
	await saveInventory(set, lines);
	return { set, lines, fetchedAt: new Date().toISOString() };
}
