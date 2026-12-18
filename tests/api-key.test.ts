import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/db', () => ({ getSavedApiKey: async () => '' }));

const { chooseApiKey } = await import('../src/lib/api-key');

describe('chooseApiKey', () => {
	it('prefers a key saved in Settings', () => {
		expect(chooseApiKey('mine', 'site')).toBe('mine');
	});

	it('falls back to the built-in key when nothing is saved', () => {
		expect(chooseApiKey('', 'site')).toBe('site');
		expect(chooseApiKey('   ', ' site ')).toBe('site');
	});

	it('returns empty when there is no key at all', () => {
		expect(chooseApiKey('', '')).toBe('');
	});
});
