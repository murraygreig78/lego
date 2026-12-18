import { describe, expect, it } from 'vitest';
import { fetchSetInventory, normaliseSetNumber, RebrickableError } from '../src/lib/rebrickable';
import setFixture from './fixtures/set.json';
import partsPage1 from './fixtures/parts-page-1.json';
import partsPage2 from './fixtures/parts-page-2.json';

describe('normaliseSetNumber', () => {
	it.each([
		['75192', '75192-1'],
		[' 10294 ', '10294-1'],
		['10294-1', '10294-1'],
		['6080-2', '6080-2'],
		['SW0001A', 'sw0001a-1'],
		['75 192', '75192-1']
	])('%s → %s', (input, expected) => {
		expect(normaliseSetNumber(input)).toBe(expected);
	});

	it.each(['', '   ', '75192-', 'abc/def', '75192-1-1'])('rejects %j', (input) => {
		expect(normaliseSetNumber(input)).toBeNull();
	});
});

function fakeFetch(routes: Record<string, { status?: number; body?: unknown }>) {
	const calls: { url: string; auth: string | null }[] = [];
	const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		calls.push({ url, auth: new Headers(init?.headers).get('Authorization') });
		const route = routes[url];
		if (!route) return new Response('not found', { status: 404 });
		return new Response(JSON.stringify(route.body ?? {}), { status: route.status ?? 200 });
	}) as typeof fetch;
	return { fn, calls };
}

const base = 'https://rebrickable.com/api/v3/lego/sets/40000-1';

describe('fetchSetInventory', () => {
	it('fetches the set and follows every parts page with the key header', async () => {
		const { fn, calls } = fakeFetch({
			[`${base}/`]: { body: setFixture },
			[`${base}/parts/?page_size=1000&inc_minifig_parts=1`]: { body: partsPage1 },
			[partsPage1.next]: { body: partsPage2 }
		});
		const { set, lines } = await fetchSetInventory('40000-1', 'test-key', fn);
		expect(set).toEqual({
			setNum: '40000-1',
			name: 'Fixture Set',
			year: 2020,
			numParts: 7,
			imgUrl: 'https://example.test/set.jpg'
		});
		expect(lines).toHaveLength(3);
		expect(lines[2]).toMatchObject({
			partNum: '3001',
			colorName: 'Red',
			isSpare: true,
			elementId: null
		});
		expect(calls.every((c) => c.auth === 'key test-key')).toBe(true);
	});

	it('explains a rejected key', async () => {
		const { fn } = fakeFetch({ [`${base}/`]: { status: 401, body: { detail: 'Invalid key' } } });
		await expect(fetchSetInventory('40000-1', 'bad', fn)).rejects.toThrow(/API key/);
	});

	it('explains an unknown set', async () => {
		const { fn } = fakeFetch({});
		await expect(fetchSetInventory('40000-1', 'k', fn)).rejects.toBeInstanceOf(RebrickableError);
		await expect(fetchSetInventory('40000-1', 'k', fn)).rejects.toThrow(/no set/);
	});
});
