import { createServer } from 'node:http';
import {
	listBookingFormsOp,getBookingFormOp,saveBookingFormOp,publishBookingFormOp,deleteBookingFormOp,getResourceBookingFormOp,
	activateResourceOp,
	bulkResourceActionOp,
 getResourceTypeServicesOp, setResourceTypeServicesOp,
 listExtrasOp, saveExtraOp, previewBookingOp,
	approveOp,
	cancelOp,
	checkInOp,
	closeSiteOp,
	completeOp,
	createAvailabilityExceptionOp,
	createBookingOp,
	createResourceOp,
	createResourceTypeOp,
	createRuleOp,
	createSiteOp,
	deactivateResourceOp,
	deleteAvailabilityExceptionOp,
	deleteResourceHoursOp,
	deleteResourceOp,
	deleteResourceTypeOp,
	deleteRuleOp,
	getBookingOp,
	getPaymentOp,
	getResourceHoursOp,
	getResourceOp,
	getResourceTypeOp,
	getSiteHoursOp,
	getSiteOp,
	listAllBookings,
	listAvailabilityExceptionsOp,
	listBookingsOp,
	listPaymentsNeedingReconciliationOp,
	listResourcesOp,
	listResourceTypesOp,
	listRulesOp,
	listSitesOp,
	markPaymentPaidOp,
	markRefundSucceededOp,
	noShowOp,
	onPaymentPaid,
	receivePaymentWebhookOp,
	rejectOp,
	reopenSiteOp,
	resetAvailabilityExceptionsState,
	resetBookingsState,
	resetPaymentsState,
	resetResourceTypesState,
	resetRulesState,
	ruleImpactOp,
	searchAvailabilityOp,
	setResourceHoursOp,
	setResourceMaintenanceOp,
	setSiteHoursOp,
	updateResourceOp,
	updateResourceTypeOp,
	updateRuleOp,
	updateSiteOp,
	upcomingBookingSummaryOp,
} from '@booking-core/api-client';

// Runs the same demo "backend" logic as each app's in-browser MSW mocks
// (web/packages/api-client/src/scenarios/*Operations.ts), but as one real HTTP
// server both apps can point at — so creating a resource type in console,
// booking it in member, and approving it back in console all see the same
// state. See docs/frontend.md's "Mocks" section.

const PORT = Number(process.env.PORT ?? 4000);

// contracts/openapi.yaml's `servers: - url: /api/v1` — every route below is
// matched against the pathname with this prefix stripped off.
const API_BASE = '/api/v1';

const ROUTES = [
 {method:'GET',pattern:/^\/booking-forms$/,handler:ctx=>listBookingFormsOp({limit:ctx.query.get('limit'),cursor:ctx.query.get('cursor')})},
 {method:'POST',pattern:/^\/booking-forms$/,handler:ctx=>saveBookingFormOp(ctx.body)},
 {method:'GET',pattern:/^\/booking-forms\/([^/]+)$/,handler:(_ctx,[id])=>getBookingFormOp(id)},
 {method:'PATCH',pattern:/^\/booking-forms\/([^/]+)$/,handler:(ctx,[id])=>saveBookingFormOp(ctx.body,id)},
 {method:'DELETE',pattern:/^\/booking-forms\/([^/]+)$/,handler:(_ctx,[id])=>deleteBookingFormOp(id)},
 {method:'POST',pattern:/^\/booking-forms\/([^/]+)\/publish$/,handler:(ctx,[id])=>publishBookingFormOp(id,ctx.body)},
 {method:'GET',pattern:/^\/resources\/([^/]+)\/booking-form$/,handler:(_ctx,[id])=>getResourceBookingFormOp(id)},
 {method: 'GET', pattern: /^\/resource-types\/([^/]+)\/sites\/([^/]+)\/services$/, handler: (_ctx, [typeId, siteId]) => getResourceTypeServicesOp(typeId, siteId)},
 {method: 'PUT', pattern: /^\/resource-types\/([^/]+)\/sites\/([^/]+)\/services$/, handler: (ctx, [typeId, siteId]) => setResourceTypeServicesOp(typeId, siteId, ctx.body)},

 {method: 'GET', pattern: /^\/extras$/, handler: (ctx) => listExtrasOp({limit: ctx.query.get('limit'), cursor: ctx.query.get('cursor')})},
 {method: 'POST', pattern: /^\/extras$/, handler: (ctx) => saveExtraOp(ctx.body)},
 {method: 'PATCH', pattern: /^\/extras\/([^/]+)$/, handler: (ctx, [id]) => saveExtraOp(ctx.body, id)},
 {method: 'POST', pattern: /^\/bookings\/preview$/, handler: (ctx) => previewBookingOp(ctx.body)},
	{
		method: 'GET',
		pattern: /^\/resource-types$/,
		handler: (ctx) =>
			listResourceTypesOp({ limit: ctx.query.get('limit'), cursor: ctx.query.get('cursor') }),
	},
	{ method: 'POST', pattern: /^\/resource-types$/, handler: (ctx) => createResourceTypeOp(ctx.body) },
	{
		method: 'GET',
		pattern: /^\/resource-types\/([^/]+)$/,
		handler: (_ctx, [id]) => getResourceTypeOp(id),
	},
	{
		method: 'PATCH',
		pattern: /^\/resource-types\/([^/]+)$/,
		handler: (ctx, [id]) => updateResourceTypeOp(id, ctx.body),
	},
	{
		method: 'GET',
		pattern: /^\/resources$/,
		handler: (ctx) =>
			listResourcesOp({
				resourceTypeId: ctx.query.get('resourceTypeId'),
				siteId: ctx.query.get('siteId'),
				limit: ctx.query.get('limit'),
				cursor: ctx.query.get('cursor'),
			}),
	},
	{ method: 'POST', pattern: /^\/resources$/, handler: (ctx) => createResourceOp(ctx.body) },
	{ method: 'POST', pattern: /^\/resources\/bulk-action$/, handler: (ctx) => bulkResourceActionOp(ctx.body, listAllBookings()) },
	{ method: 'DELETE', pattern: /^\/resources\/([^/]+)$/, handler: (_ctx, [id]) => deleteResourceOp(id, listAllBookings()) },
	{ method: 'DELETE', pattern: /^\/resource-types\/([^/]+)$/, handler: (_ctx, [id]) => deleteResourceTypeOp(id) },
	{ method: 'GET', pattern: /^\/resources\/([^/]+)$/, handler: (_ctx, [id]) => getResourceOp(id) },
	{
		method: 'PATCH',
		pattern: /^\/resources\/([^/]+)$/,
		handler: (ctx, [id]) => updateResourceOp(id, ctx.body, listAllBookings()),
	},
	{
		method: 'POST',
		pattern: /^\/resources\/([^/]+)\/maintenance$/,
		handler: (ctx, [id]) => setResourceMaintenanceOp(id, ctx.body),
	},
	{
		method: 'POST',
		pattern: /^\/resources\/([^/]+)\/activate$/,
		handler: (_ctx, [id]) => activateResourceOp(id),
	},
	{
		method: 'POST',
		pattern: /^\/resources\/([^/]+)\/deactivate$/,
		handler: (_ctx, [id]) => deactivateResourceOp(id),
	},
	{
		method: 'GET',
		pattern: /^\/resources\/([^/]+)\/hours$/,
		handler: (_ctx, [id]) => getResourceHoursOp(id),
	},
	{
		method: 'PUT',
		pattern: /^\/resources\/([^/]+)\/hours$/,
		handler: (ctx, [id]) => setResourceHoursOp(id, ctx.body),
	},
	{
		method: 'DELETE',
		pattern: /^\/resources\/([^/]+)\/hours$/,
		handler: (_ctx, [id]) => deleteResourceHoursOp(id),
	},
	{
		method: 'GET',
		pattern: /^\/sites$/,
		handler: (ctx) => listSitesOp({ limit: ctx.query.get('limit'), cursor: ctx.query.get('cursor') }),
	},
	{ method: 'POST', pattern: /^\/sites$/, handler: (ctx) => createSiteOp(ctx.body) },
	{ method: 'GET', pattern: /^\/sites\/([^/]+)$/, handler: (_ctx, [id]) => getSiteOp(id) },
	{
		method: 'PATCH',
		pattern: /^\/sites\/([^/]+)$/,
		handler: (ctx, [id]) => updateSiteOp(id, ctx.body),
	},
	{
		method: 'GET',
		pattern: /^\/sites\/([^/]+)\/hours$/,
		handler: (_ctx, [id]) => getSiteHoursOp(id),
	},
	{
		method: 'PUT',
		pattern: /^\/sites\/([^/]+)\/hours$/,
		handler: (ctx, [id]) => setSiteHoursOp(id, ctx.body),
	},
	{
		method: 'POST',
		pattern: /^\/sites\/([^/]+)\/close$/,
		handler: (_ctx, [id]) => closeSiteOp(id, listAllBookings()),
	},
	{
		method: 'POST',
		pattern: /^\/sites\/([^/]+)\/reopen$/,
		handler: (_ctx, [id]) => reopenSiteOp(id),
	},
	{
		method: 'GET',
		pattern: /^\/availability$/,
		handler: (ctx) =>
			searchAvailabilityOp({
				siteId: ctx.query.get('siteId'),
				resourceTypeId: ctx.query.get('resourceTypeId'),
				resourceId: ctx.query.get('resourceId'),
				date: ctx.query.get('date'),
			}),
	},
	{
		method: 'GET',
		pattern: /^\/availability-exceptions$/,
		handler: (ctx) =>
			listAvailabilityExceptionsOp({
				siteId: ctx.query.get('siteId'),
				resourceTypeId: ctx.query.get('resourceTypeId'),
				resourceId: ctx.query.get('resourceId'),
				limit: ctx.query.get('limit'),
				cursor: ctx.query.get('cursor'),
			}),
	},
	{
		method: 'POST',
		pattern: /^\/availability-exceptions$/,
		handler: (ctx) => createAvailabilityExceptionOp(ctx.body, listAllBookings()),
	},
	{
		method: 'DELETE',
		pattern: /^\/availability-exceptions\/([^/]+)$/,
		handler: (_ctx, [id]) => deleteAvailabilityExceptionOp(id),
	},
	{
		method: 'GET',
		pattern: /^\/bookings\/upcoming-summary$/,
		handler: () => upcomingBookingSummaryOp(),
	},
	{
		method: 'GET',
		pattern: /^\/bookings$/,
		handler: (ctx) =>
			listBookingsOp({
				resourceId: ctx.query.get('resourceId'),
				resourceTypeId: ctx.query.get('resourceTypeId'),
				siteId: ctx.query.get('siteId'),
				memberId: ctx.query.get('memberId'),
				status: ctx.query.get('status'),
				from: ctx.query.get('from'),
				to: ctx.query.get('to'),
				limit: ctx.query.get('limit'),
				cursor: ctx.query.get('cursor'),
			}),
	},
	{
		method: 'POST',
		pattern: /^\/bookings$/,
		handler: (ctx) => createBookingOp(ctx.body, ctx.headers['idempotency-key']),
	},
	{ method: 'GET', pattern: /^\/bookings\/([^/]+)$/, handler: (_ctx, [id]) => getBookingOp(id) },
	{
		method: 'POST',
		pattern: /^\/bookings\/([^/]+)\/check-in$/,
		handler: (_ctx, [id]) => checkInOp(id),
	},
	{
		method: 'POST',
		pattern: /^\/bookings\/([^/]+)\/complete$/,
		handler: (_ctx, [id]) => completeOp(id),
	},
	{
		method: 'POST',
		pattern: /^\/bookings\/([^/]+)\/no-show$/,
		handler: (_ctx, [id]) => noShowOp(id),
	},
	{ method: 'POST', pattern: /^\/bookings\/([^/]+)\/cancel$/, handler: (_ctx, [id]) => cancelOp(id) },
	{
		method: 'POST',
		pattern: /^\/bookings\/([^/]+)\/approve$/,
		handler: (_ctx, [id]) => approveOp(id),
	},
	{
		method: 'POST',
		pattern: /^\/bookings\/([^/]+)\/reject$/,
		handler: (ctx, [id]) => rejectOp(id, ctx.body),
	},
	{
		method: 'GET',
		pattern: /^\/rules$/,
		handler: (ctx) =>
			listRulesOp({
				consequence: ctx.query.get('consequence'),
				siteId: ctx.query.get('siteId'),
				resourceTypeId: ctx.query.get('resourceTypeId'),
				resourceId: ctx.query.get('resourceId'),
				limit: ctx.query.get('limit'),
				cursor: ctx.query.get('cursor'),
			}),
	},
	{ method: 'POST', pattern: /^\/rules$/, handler: (ctx) => createRuleOp(ctx.body) },
	{
		method: 'PATCH',
		pattern: /^\/rules\/([^/]+)$/,
		handler: (ctx, [id]) => updateRuleOp(id, ctx.body),
	},
	{ method: 'DELETE', pattern: /^\/rules\/([^/]+)$/, handler: (_ctx, [id]) => deleteRuleOp(id) },
	{ method: 'POST', pattern: /^\/rules\/impact$/, handler: (ctx) => ruleImpactOp(ctx.body) },
	// Registered before the generic `/payments/([^/]+)$` route below so
	// "reconciliation" isn't matched as a payment id (same ordering concern
	// as `/resource-types` vs. `/resource-types/:id`, applied to payments).
	{
		method: 'GET',
		pattern: /^\/payments\/reconciliation$/,
		handler: (ctx) =>
			listPaymentsNeedingReconciliationOp({
				limit: ctx.query.get('limit'),
				cursor: ctx.query.get('cursor'),
			}),
	},
	{ method: 'GET', pattern: /^\/payments\/([^/]+)$/, handler: (_ctx, [id]) => getPaymentOp(id) },
	{
		method: 'POST',
		pattern: /^\/payments\/([^/]+)\/mark-paid$/,
		handler: (ctx, [id]) => {
			const result = markPaymentPaidOp(id, ctx.body);
			// The awaiting_payment gate (bookingsOperations.ts's
			// `onPaymentPaid`) resumes once the linked booking's payment is
			// marked paid — orchestrated here since paymentsOperations.ts can't
			// import bookingsOperations.ts back (see that file's own comment).
			if (result.status === 200) onPaymentPaid(result.body.bookingId);
			return result;
		},
	},
	{
		method: 'POST',
		pattern: /^\/refunds\/([^/]+)\/mark-succeeded$/,
		handler: (ctx, [id]) => markRefundSucceededOp(id, ctx.body),
	},
	// contracts/openapi.yaml's `security: []` on this one route: a payment
	// gateway's own callback, verified by the gateway's own signature instead
	// of a bearer token/X-Tenant-Id — but this mock server doesn't actually
	// extract or check either of those on any route today (the CORS headers
	// above merely allow them through), so there's no auth gate to skip here;
	// this route is wired exactly like every other one.
	{
		method: 'POST',
		pattern: /^\/webhooks\/payments\/([^/]+)\/tenants\/([^/]+)$/,
		handler: (ctx, [gateway, tenantId]) => receivePaymentWebhookOp(gateway, tenantId, ctx.body),
	},
	{
		method: 'POST',
		pattern: /^\/__reset$/,
		handler: () => {
			resetResourceTypesState();
			resetAvailabilityExceptionsState();
			resetBookingsState();
			resetRulesState();
			resetPaymentsState();
			return { status: 204, body: undefined };
		},
	},
];

const CORS_HEADERS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
	'Access-Control-Allow-Headers': 'Content-Type, X-Tenant-Id, Authorization, Idempotency-Key',
};

async function readJsonBody(req) {
	const chunks = [];
	for await (const chunk of req) {
		chunks.push(chunk);
	}
	if (chunks.length === 0) {
		return undefined;
	}
	return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = createServer(async (req, res) => {
	if (req.method === 'OPTIONS') {
		res.writeHead(204, CORS_HEADERS);
		res.end();
		return;
	}

	const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

	if (url.pathname !== API_BASE && !url.pathname.startsWith(`${API_BASE}/`)) {
		res.writeHead(404, { ...CORS_HEADERS, 'Content-Type': 'application/json' });
		res.end(JSON.stringify({ code: 'NOT_FOUND', detail: `No route for ${req.method} ${url.pathname}` }));
		return;
	}
	const pathname = url.pathname.slice(API_BASE.length) || '/';
	const route = ROUTES.find((r) => r.method === req.method && r.pattern.test(pathname));

	if (!route) {
		res.writeHead(404, { ...CORS_HEADERS, 'Content-Type': 'application/json' });
		res.end(JSON.stringify({ code: 'NOT_FOUND', detail: `No route for ${req.method} ${pathname}` }));
		return;
	}

	try {
		const body = await readJsonBody(req);
		const match = route.pattern.exec(pathname);
		const {
			status,
			body: responseBody,
			headers: extraHeaders,
		} = route.handler({ query: url.searchParams, body, headers: req.headers }, match.slice(1));

		res.writeHead(status, { ...CORS_HEADERS, ...extraHeaders, 'Content-Type': 'application/json' });
		res.end(responseBody === undefined ? undefined : JSON.stringify(responseBody));
	} catch (error) {
		console.error(error);
		res.writeHead(500, { ...CORS_HEADERS, 'Content-Type': 'application/json' });
		res.end(JSON.stringify({ code: 'UNKNOWN_ERROR', detail: String(error) }));
	}
});

server.listen(PORT, () => {
	console.log(`Shared mock backend listening on http://localhost:${PORT}${API_BASE}`);
	console.log(`Point both apps' public/config.js apiUrl at http://localhost:${PORT}${API_BASE} with apiMode: "real".`);
});
