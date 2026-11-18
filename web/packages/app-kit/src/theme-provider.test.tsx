// Renders the provider (rather than testing pure functions) because the
// behavior under test — resolving "system" via matchMedia, toggling the
// `dark` class on <html>, and persisting to localStorage — only happens
// through the provider's own effects, not a pure computation.
import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_THEME_STORAGE_KEY, ThemeProvider, useTheme } from './theme-provider';

function mockMatchMedia(matches: boolean) {
	const listeners = new Set<() => void>();
	window.matchMedia = vi.fn().mockReturnValue({
		matches,
		addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
		removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
	});
	return listeners;
}

function Consumer() {
	const { theme, setTheme } = useTheme();
	return (
		<div>
			<span data-testid='theme'>{theme}</span>
			<button onClick={() => setTheme('dark')} type='button'>
				Set dark
			</button>
		</div>
	);
}

beforeEach(() => {
	window.localStorage.clear();
	document.documentElement.classList.remove('dark');
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('useTheme', () => {
	it('throws when used outside a ThemeProvider', () => {
		const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		expect(() => renderHook(() => useTheme())).toThrow(
			'useTheme must be used within a ThemeProvider',
		);
		consoleSpy.mockRestore();
	});
});

describe('ThemeProvider', () => {
	it('falls back to defaultTheme when localStorage holds garbage', () => {
		mockMatchMedia(false);
		window.localStorage.setItem(DEFAULT_THEME_STORAGE_KEY, 'not-a-theme');

		render(
			<ThemeProvider>
				<Consumer />
			</ThemeProvider>,
		);

		expect(screen.getByTestId('theme')).toHaveTextContent('system');
	});

	it('resolves "system" to the OS dark preference and toggles the dark class', () => {
		mockMatchMedia(true);

		render(
			<ThemeProvider>
				<Consumer />
			</ThemeProvider>,
		);

		expect(document.documentElement.classList.contains('dark')).toBe(true);
	});

	it('removes the dark class when the OS preference is light', () => {
		mockMatchMedia(false);

		render(
			<ThemeProvider>
				<Consumer />
			</ThemeProvider>,
		);

		expect(document.documentElement.classList.contains('dark')).toBe(false);
	});

	it('persists an explicit choice to localStorage and applies it', () => {
		mockMatchMedia(false);
		render(
			<ThemeProvider>
				<Consumer />
			</ThemeProvider>,
		);

		act(() => {
			screen.getByText('Set dark').click();
		});

		expect(window.localStorage.getItem(DEFAULT_THEME_STORAGE_KEY)).toBe('dark');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
		expect(screen.getByTestId('theme')).toHaveTextContent('dark');
	});
});
