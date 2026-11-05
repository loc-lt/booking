import { defineConfig, devices } from '@playwright/test';

// Fixed, out-of-the-way ports so this never collides with a dev session
// someone already has running on the usual 5173+ Vite ports.
const CONSOLE_PORT = 5301;
const MEMBER_PORT = 5302;
const MOCK_SERVER_PORT = 4000;

export const CONSOLE_URL = `http://localhost:${CONSOLE_PORT}`;
export const MEMBER_URL = `http://localhost:${MEMBER_PORT}`;
export const MOCK_SERVER_URL = `http://localhost:${MOCK_SERVER_PORT}`;

export default defineConfig({
	testDir: './e2e',
	// The demo script is one continuous narrative — a space created in step 1
	// is booked in step 2, etc. — so tests run in file order, not shuffled.
	fullyParallel: false,
	workers: 1,
	retries: 0,
	reporter: 'list',
	use: {
		trace: 'retain-on-failure',
		// This sandboxed/Nix environment doesn't have the shared libraries
		// Playwright's own downloaded Chromium needs (missing libglib etc.) —
		// use the system-installed browser instead. Not needed on a normal
		// dev machine or in CI with a standard Playwright-image base.
		launchOptions: {
			executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH,
		},
	},
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: [
		{
			command: `pnpm --filter mock-server dev`,
			url: `${MOCK_SERVER_URL}/resource-types`,
			reuseExistingServer: true,
			timeout: 30_000,
		},
		{
			// `pnpm ... exec vite ...` (not `dev -- ...`) — the `dev` script is
			// just `vite` with no args, and `pnpm run dev -- --port` ends up
			// passing vite a literal extra `--` that makes it ignore the port
			// flags entirely and fall back to scanning for a free port.
			command: `pnpm --filter console exec vite --port ${CONSOLE_PORT} --strictPort`,
			url: CONSOLE_URL,
			reuseExistingServer: true,
			timeout: 30_000,
		},
		{
			command: `pnpm --filter member exec vite --port ${MEMBER_PORT} --strictPort`,
			url: MEMBER_URL,
			reuseExistingServer: true,
			timeout: 30_000,
		},
	],
});
