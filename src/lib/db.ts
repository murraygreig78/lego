import Dexie, { type EntityTable } from 'dexie';
import type { Counts, InventoryLine, SetInfo } from './checklist';

/** A set's inventory as fetched from Rebrickable, cached so a check works offline. */
export type StoredInventory = {
	setNum: string;
	set: SetInfo;
	lines: InventoryLine[];
	fetchedAt: string;
};

/** The counting progress for one set. */
export type StoredCheck = {
	setNum: string;
	counts: Counts;
	startedAt: string;
	updatedAt: string;
};

type Setting = { key: string; value: string };

const db = new Dexie('lego-set-check') as Dexie & {
	inventories: EntityTable<StoredInventory, 'setNum'>;
	checks: EntityTable<StoredCheck, 'setNum'>;
	settings: EntityTable<Setting, 'key'>;
};

db.version(1).stores({
	inventories: 'setNum',
	checks: 'setNum, updatedAt',
	settings: 'key'
});

export async function getSavedApiKey(): Promise<string> {
	return (await db.settings.get('rebrickableApiKey'))?.value ?? '';
}

export async function setSavedApiKey(value: string): Promise<void> {
	const trimmed = value.trim();
	if (trimmed) await db.settings.put({ key: 'rebrickableApiKey', value: trimmed });
	else await db.settings.delete('rebrickableApiKey');
}

export const getInventory = (setNum: string) => db.inventories.get(setNum);

export async function saveInventory(set: SetInfo, lines: InventoryLine[]): Promise<void> {
	await db.inventories.put({ setNum: set.setNum, set, lines, fetchedAt: new Date().toISOString() });
}

export const getCheck = (setNum: string) => db.checks.get(setNum);

export async function saveCounts(setNum: string, counts: Counts): Promise<void> {
	const now = new Date().toISOString();
	const existing = await db.checks.get(setNum);
	await db.checks.put({ setNum, counts, startedAt: existing?.startedAt ?? now, updatedAt: now });
}

export async function resetCheck(setNum: string): Promise<void> {
	await db.checks.delete(setNum);
}

/** Sets with a check in progress, most recently touched first. */
export async function recentChecks(): Promise<{ check: StoredCheck; set: SetInfo | null }[]> {
	const checks = await db.checks.orderBy('updatedAt').reverse().toArray();
	return Promise.all(
		checks.map(async (check) => ({
			check,
			set: (await db.inventories.get(check.setNum))?.set ?? null
		}))
	);
}
