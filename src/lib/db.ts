import Dexie, { type EntityTable } from 'dexie';
import type { Counts, InventoryLine, SetInfo } from './checklist';
import {
	applyDelta,
	removalDelta,
	toStorablePieces,
	type CountDelta,
	type PhotoPiece
} from './photos';
import type { ScanOutcome } from './scan-shortlist';

/** A set's inventory as fetched from Rebrickable, cached so a check works offline. */
export type StoredInventory = {
	setNum: string;
	set: SetInfo;
	lines: InventoryLine[];
	fetchedAt: string;
	/** When the set was last opened in the app. Missing on sets saved before this was added. */
	openedAt?: string;
};

/** The counting progress for one set. */
export type StoredCheck = {
	setNum: string;
	counts: Counts;
	startedAt: string;
	updatedAt: string;
};

/** A photo of pieces for a set, kept only in this browser. */
export type StoredPhoto = {
	id: string;
	setNum: string;
	/** JPEG, resized on the device. */
	blob: Blob;
	width: number;
	height: number;
	createdAt: string;
	pieces: PhotoPiece[];
};

/** A piece identified with the camera and confirmed by the user. */
export type StoredScan = {
	id: string;
	setNum: string;
	/** The checklist row (`partNum:colorId`) it was counted towards. */
	key: string;
	quantity: number;
	/** A small picture trimmed to the piece (a few kilobytes). */
	picture: Blob;
	createdAt: string;
	/** How it was found. Missing on scans saved before the phone made its own shortlist. */
	outcome?: ScanOutcome;
};

type Setting = { key: string; value: string };

const db = new Dexie('lego-set-check') as Dexie & {
	inventories: EntityTable<StoredInventory, 'setNum'>;
	checks: EntityTable<StoredCheck, 'setNum'>;
	settings: EntityTable<Setting, 'key'>;
	photos: EntityTable<StoredPhoto, 'id'>;
	scans: EntityTable<StoredScan, 'id'>;
};

db.version(1).stores({
	inventories: 'setNum',
	checks: 'setNum, updatedAt',
	settings: 'key'
});

db.version(2).stores({
	photos: 'id, setNum, createdAt'
});

db.version(3).stores({
	scans: 'id, setNum, createdAt'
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

/** Clears a set's counts, its scans, and the assignments in its photos that fed them. */
export async function resetCheck(setNum: string): Promise<void> {
	await db.transaction('rw', db.checks, db.photos, db.scans, async () => {
		await db.checks.delete(setNum);
		await db.scans.where('setNum').equals(setNum).delete();
		await db.photos
			.where('setNum')
			.equals(setNum)
			.modify((photo) => {
				photo.pieces = photo.pieces.map((piece) => {
					const copy = { ...piece };
					delete copy.assignedKey;
					return copy;
				});
			});
	});
}

/** Adds a delta to a set's stored counts. Call inside a transaction that covers `checks`. */
async function applyToCounts(setNum: string, delta: CountDelta): Promise<Counts> {
	const now = new Date().toISOString();
	const existing = await db.checks.get(setNum);
	const counts = applyDelta(existing?.counts ?? {}, delta);
	if (Object.keys(delta).length > 0) {
		await db.checks.put({ setNum, counts, startedAt: existing?.startedAt ?? now, updatedAt: now });
	}
	return counts;
}

export const getPhoto = (id: string) => db.photos.get(id);

export const listPhotos = (setNum: string) =>
	db.photos.where('setNum').equals(setNum).sortBy('createdAt');

export async function addPhoto(photo: Omit<StoredPhoto, 'id' | 'createdAt'>): Promise<string> {
	const id = crypto.randomUUID();
	await db.photos.add({ ...photo, id, createdAt: new Date().toISOString() });
	// Ask the browser not to clear photos under storage pressure. It may say no; that's fine.
	void navigator.storage?.persist?.();
	return id;
}

/** Saves a photo's pieces and the matching change to counts together. Returns the new counts. */
export async function savePhotoPieces(
	photo: StoredPhoto,
	pieces: PhotoPiece[],
	delta: CountDelta
): Promise<Counts> {
	return db.transaction('rw', db.checks, db.photos, async () => {
		await db.photos.update(photo.id, { pieces: toStorablePieces(pieces) });
		return applyToCounts(photo.setNum, delta);
	});
}

/** Deletes a photo and takes the pieces assigned from it off the counts. */
export async function deletePhoto(photo: StoredPhoto): Promise<void> {
	await db.transaction('rw', db.checks, db.photos, async () => {
		const current = await db.photos.get(photo.id);
		if (!current) return;
		await db.photos.delete(photo.id);
		await applyToCounts(photo.setNum, removalDelta(current.pieces));
	});
}

/** A set's scans, newest first. */
export async function listScans(setNum: string): Promise<StoredScan[]> {
	return (await db.scans.where('setNum').equals(setNum).sortBy('createdAt')).reverse();
}

/** How every saved scan was found, across all sets. */
export async function scanOutcomes(): Promise<ScanOutcome[]> {
	return (await db.scans.toArray()).flatMap((s) => (s.outcome ? [s.outcome] : []));
}

/** Saves a confirmed scan and adds one to its part's count. Returns both. */
export async function addScan(
	setNum: string,
	key: string,
	picture: Blob,
	outcome: ScanOutcome
): Promise<{ scan: StoredScan; counts: Counts }> {
	const scan: StoredScan = {
		id: crypto.randomUUID(),
		setNum,
		key,
		quantity: 1,
		picture,
		createdAt: new Date().toISOString(),
		outcome
	};
	const counts = await db.transaction('rw', db.checks, db.scans, async () => {
		await db.scans.add(scan);
		return applyToCounts(setNum, { [key]: 1 });
	});
	return { scan, counts };
}

/** Counts one more piece identical to a scan. Returns the new counts. */
export async function addSamePiece(id: string): Promise<Counts | null> {
	return db.transaction('rw', db.checks, db.scans, async () => {
		const scan = await db.scans.get(id);
		if (!scan) return null;
		await db.scans.update(id, { quantity: scan.quantity + 1 });
		return applyToCounts(scan.setNum, { [scan.key]: 1 });
	});
}

/** Removes a scan and takes its pieces off the count. Returns the new counts. */
export async function removeScan(id: string): Promise<Counts | null> {
	return db.transaction('rw', db.checks, db.scans, async () => {
		const scan = await db.scans.get(id);
		if (!scan) return null;
		await db.scans.delete(id);
		return applyToCounts(scan.setNum, { [scan.key]: -scan.quantity });
	});
}

/** Records that a set was opened, so it moves to the top of the home page's list. */
export async function markOpened(setNum: string): Promise<void> {
	await db.inventories.update(setNum, { openedAt: new Date().toISOString() });
}

export type RecentSet = {
	set: SetInfo;
	lines: InventoryLine[];
	check: StoredCheck | null;
	/** The latest of opening, counting and fetching. */
	lastUsed: string;
};

/** Every set looked up in this browser, most recently used first, counted or not. */
export async function recentSets(): Promise<RecentSet[]> {
	const [inventories, checks] = await Promise.all([db.inventories.toArray(), db.checks.toArray()]);
	const checkBySet = new Map(checks.map((c) => [c.setNum, c]));
	return inventories
		.map((inv) => {
			const check = checkBySet.get(inv.setNum) ?? null;
			const times = [inv.openedAt, check?.updatedAt, inv.fetchedAt].filter(Boolean) as string[];
			return { set: inv.set, lines: inv.lines, check, lastUsed: times.sort().at(-1) ?? '' };
		})
		.sort((a, b) => b.lastUsed.localeCompare(a.lastUsed));
}

/** Takes a set off the list: its parts list, counts, photos and scans. */
export async function forgetSet(setNum: string): Promise<void> {
	await db.transaction('rw', db.inventories, db.checks, db.photos, db.scans, async () => {
		await db.inventories.delete(setNum);
		await db.checks.delete(setNum);
		await db.photos.where('setNum').equals(setNum).delete();
		await db.scans.where('setNum').equals(setNum).delete();
	});
}
