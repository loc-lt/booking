import { expect, test } from '@playwright/test';
import { CONSOLE_URL, MEMBER_URL, MOCK_SERVER_URL } from '../playwright.config';

/**
 * Runs the December demo's seven-step script end to end
 * (docs/demo-plan.md), against the shared mock server so console and
 * member genuinely see each other's data — the same setup the real demo
 * runs on. One continuous test, since the steps are one continuous
 * narrative: the space created in step 1 is the one booked in step 2, etc.
 *
 * Run before each rehearsal (docs/frontend.md's testing table). If a step
 * here breaks, the live demo would break the same way.
 */

const POD_LABEL = 'Demo Pod';
const POD_KEY = `demo_pod_${Date.now()}`;

test.beforeAll(async ({ request }) => {
	await request.post(`${MOCK_SERVER_URL}/__reset`);
});

test('walks the full demo script, steps 1 through 7', async ({ page, context }) => {
	const podCard = () => page.locator('[data-slot="card"]').filter({ hasText: POD_LABEL });

	// ---- Step 1: set up a space — a resource type with a custom field and three resources, no deploy ----
	await page.goto(`${CONSOLE_URL}/resource-types`);
	await page.fill('#label', POD_LABEL);
	await page.fill('#key', POD_KEY);
	await page.click('text=Add custom field');
	await page.fill('#field-0-label', 'Floor');
	await page.fill('#field-0-key', 'floor');
	await page.click('button:has-text("Create resource type")');
	await expect(podCard()).toBeVisible();

	// The form stays open after each create (for rapid-fire adding), so only
	// the first resource needs "Add resource" clicked to open it.
	await podCard().getByRole('button', { name: 'Add resource' }).click();
	for (const label of ['Demo Pod 1', 'Demo Pod 2', 'Demo Pod 3']) {
		await podCard().locator('input[placeholder="Phone Booth 4"]').fill(label);
		await podCard().getByRole('button', { name: 'Create resource' }).click();
		await expect(podCard().getByText(label, { exact: true })).toBeVisible();
	}

	// ---- Step 2: book it — member searches, books, gets a confirmation ----
	const memberPage = await context.newPage();
	await memberPage.goto(MEMBER_URL);
	const podSearchCard = () => memberPage.locator('[data-slot="card"]').filter({ hasText: 'Demo Pod 1' });
	await expect(podSearchCard()).toBeVisible();
	await podSearchCard().getByRole('button', { name: '9:00 AM' }).click();
	await memberPage.waitForSelector('text=Book this slot');
	await memberPage.click('text=Book this slot');
	await expect(memberPage.getByText('Booking confirmed')).toBeVisible();
	await expect(memberPage.getByText('Confirmed', { exact: true })).toBeVisible();

	// ---- Step 3: walk the lifecycle — check in, complete; cancel another; a third becomes no-show ----
	// Three more bookings on the other two pods, to walk through the rest of the lifecycle.
	for (const pod of ['Demo Pod 2', 'Demo Pod 2', 'Demo Pod 3']) {
		await memberPage.goto(MEMBER_URL);
		const card = memberPage.locator('[data-slot="card"]').filter({ hasText: pod });
		const freeSlot = card.getByRole('button', { name: /^(9:30|10:00|10:30) AM$/, disabled: false }).first();
		await freeSlot.click();
		await memberPage.waitForSelector('text=Book this slot');
		await memberPage.click('text=Book this slot');
		await expect(memberPage.getByText('Booking confirmed')).toBeVisible();
	}

	await page.goto(`${CONSOLE_URL}/bookings`);
	// Scoped to "Demo Pod" throughout — the seeded demo data includes its own
	// confirmed meeting-room booking, which would otherwise collide here.
	const demoPodRows = () => page.locator('table tbody tr').filter({ hasText: 'Demo Pod' });
	await expect(demoPodRows().filter({ hasText: 'Confirmed' })).toHaveCount(4); // step 2's booking plus the three above

	// Check in and complete the first.
	await demoPodRows().filter({ hasText: 'Confirmed' }).first().getByRole('button', { name: 'Check in' }).click();
	await page.waitForTimeout(300);
	await demoPodRows()
		.filter({ hasText: 'Checked in' })
		.first()
		.getByRole('button', { name: 'Complete' })
		.click();
	await expect(demoPodRows().filter({ hasText: 'Completed' })).toHaveCount(1);

	// Cancel the second.
	await demoPodRows().filter({ hasText: 'Confirmed' }).first().getByRole('button', { name: 'Cancel' }).click();
	await page.getByRole('button', { name: 'Cancel booking' }).click();
	await expect(demoPodRows().filter({ hasText: 'Cancelled' })).toHaveCount(1);

	// Mark the third as a no-show.
	await demoPodRows().filter({ hasText: 'Confirmed' }).first().getByRole('button', { name: 'No-show' }).click();
	await expect(demoPodRows().filter({ hasText: 'No-show' })).toHaveCount(1);

	// ---- Step 4: change rules live — a new rule blocks the next booking, with the reason ----
	await page.goto(`${CONSOLE_URL}/rules`);
	await page.fill('#create-rule-label', 'Demo Pod bookings over 4 hours need review');
	await page.click('#create-rule-scope-kind');
	await page.click('[role="option"]:has-text("Resource type")');
	await page.click('#create-rule-scope-type');
	await page.click(`[role="option"]:has-text("${POD_LABEL}")`);
	await page.click('text=Add condition');
	await page.click('[id^="create-rule-condition-0-field"]');
	await page.click('[role="option"]:has-text("Booking duration")');
	await page.click('[id^="create-rule-condition-0-operator"]');
	await page.click('[role="option"]:has-text("is more than")');
	await page.fill('[id^="create-rule-condition-0-value"]', '240');
	await page.click('button:has-text("Create rule")');
	await expect(page.getByText('Demo Pod bookings over 4 hours need review')).toBeVisible();

	await memberPage.goto(MEMBER_URL);
	const pod1Card = memberPage.locator('[data-slot="card"]').filter({ hasText: 'Demo Pod 1' });
	await pod1Card.getByRole('button', { name: '10:00 AM' }).click();
	await memberPage.click('#booking-duration');
	await memberPage.click('[role="option"]:has-text("5h")');
	await memberPage.click('text=Book this slot');
	await expect(
		memberPage.getByText('Demo Pod bookings over 4 hours need review'),
	).toBeVisible();

	// ---- Step 5: change the flow live — instant switches to approval, admin approves ----
	await page.goto(`${CONSOLE_URL}/resource-types`);
	await podCard().getByRole('button', { name: 'Edit flow config' }).click();
	await podCard().locator('[id$="-confirmation"]').click();
	await page.click('[role="option"]:has-text("Needs approval")');
	await podCard().getByRole('button', { name: 'Save' }).click();
	await expect(podCard().getByText('approval', { exact: true })).toBeVisible();

	await memberPage.goto(MEMBER_URL);
	await pod1Card.getByRole('button', { name: '10:00 AM' }).click();
	await memberPage.click('text=Book this slot');
	await expect(memberPage.getByText('Pending approval', { exact: true })).toBeVisible();

	await page.goto(`${CONSOLE_URL}/approvals`);
	await page.getByRole('button', { name: /Demo Pod 1/ }).click();
	await page.getByRole('button', { name: 'Approve', exact: true }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click();
	// The seeded demo data has its own unrelated pending approval, so this
	// only checks that Demo Pod 1's own request has left the queue.
	await expect(page.getByRole('button', { name: /Demo Pod 1/ })).toHaveCount(0);

	// ---- Step 6: AI moment — plain language -> structured rule -> impact -> publish ----
	await page.goto(`${CONSOLE_URL}/rules`);
	await page.fill('#ai-rule-assistant-input', 'Guests book at most 2 hours');
	await page.click('button:has-text("Generate draft")');
	await expect(page.getByText('Based on:')).toBeVisible();
	await page.click('button:has-text("Test impact")');
	await page.click('button:has-text("Check impact")');
	await expect(page.getByText(/booking.*in this range/)).toBeVisible();
	await page.keyboard.press('Escape');
	await page.click('button:has-text("Create rule")');
	await expect(page.getByText('Guests book at most 2 hours')).toBeVisible();

	// ---- Step 7: proof it holds — two browsers book the same slot at the same time, one wins ----
	const raceContextA = await context.newPage();
	const raceContextB = await context.newPage();
	await raceContextA.goto(MEMBER_URL);
	await raceContextB.goto(MEMBER_URL);
	const pod3CardA = raceContextA.locator('[data-slot="card"]').filter({ hasText: 'Demo Pod 3' });
	const pod3CardB = raceContextB.locator('[data-slot="card"]').filter({ hasText: 'Demo Pod 3' });
	await pod3CardA.getByRole('button', { name: '9:00 AM' }).click();
	await pod3CardB.getByRole('button', { name: '9:00 AM' }).click();
	await raceContextA.waitForSelector('text=Book this slot');
	await raceContextB.waitForSelector('text=Book this slot');

	const [resultA, resultB] = await Promise.all([
		raceContextA.click('text=Book this slot').then(() =>
			raceContextA
				.waitForSelector('text=Booking confirmed', { timeout: 5000 })
				.then(() => 'confirmed')
				.catch(() => 'denied'),
		),
		raceContextB.click('text=Book this slot').then(() =>
			raceContextB
				.waitForSelector('text=Booking confirmed', { timeout: 5000 })
				.then(() => 'confirmed')
				.catch(() => 'denied'),
		),
	]);

	expect([resultA, resultB].sort()).toEqual(['confirmed', 'denied']);
});
