import assert from "node:assert/strict";
import test from "node:test";
import { createBrowserClient } from "@supabase/ssr";
import { loadPlannerMonths, savePlannerInstallment } from "./financial-planner-data.js";

test("loads all planner months when PostgREST caps the page size", async () => {
	const rows = [{ planner_month: 1 }, { planner_month: 2 }, { planner_month: 3 }];
	const supabase = createBrowserClient("https://example.test", "publishable-test-key", {
		isSingleton: false,
		global: {
			fetch(input) {
				const url = new URL(input);
				const offset = Number(url.searchParams.get("offset"));
				if (
					url.searchParams.get("user_id") !== "eq.user" ||
					url.searchParams.get("planner_year") !== "eq.2027" ||
					url.searchParams.get("order") !== "installment_id.asc,planner_year.asc,planner_month.asc"
				) {
					return Promise.resolve(new Response(null, { status: 400 }));
				}
				if (offset >= rows.length) {
					return Promise.resolve(new Response(null, { status: 416 }));
				}
				return Promise.resolve(
					Response.json(rows.slice(offset, offset + 2), {
						headers: { "Content-Range": offset === 0 ? "0-1/3" : "2-2/*" },
					}),
				);
			},
		},
	});

	const result = await loadPlannerMonths(
		supabase,
		"financial_planner_installment_months",
		"user",
		"installment_id",
		2027,
	);
	assert.deepEqual(result, { data: rows, error: null });
});

const installmentEdit = {
	userId: "owner",
	id: "existing",
	year: 2027,
	editing: true,
	form: {
		name: "  Laptop  ",
		cardId: "card-2",
		monthly: "1,200.50",
		startMonth: "2026-12",
		endMonth: "2027-03",
	},
};

test("updates a cross-year installment in place without rewriting its history", async () => {
	const requests = [];
	const saved = {
		id: "existing",
		user_id: "owner",
		planner_year: 2026,
		card_id: "card-2",
		name: "Laptop",
		notes: "Keep",
		monthly: 1200.5,
		start_month: "2026-12-01",
		end_month: "2027-03-01",
	};
	const supabase = createBrowserClient("https://example.test", "publishable-test-key", {
		isSingleton: false,
		global: {
			fetch(input, init) {
				const url = new URL(input);
				requests.push({ url, method: init.method, body: JSON.parse(init.body) });
				return Promise.resolve(Response.json(saved));
			},
		},
	});

	assert.deepEqual(await savePlannerInstallment(supabase, installmentEdit), saved);
	assert.equal(requests.length, 1);
	const [{ url, method, body }] = requests;
	assert.equal(method, "PATCH");
	assert.equal(url.pathname, "/rest/v1/financial_planner_installments");
	assert.equal(url.searchParams.get("user_id"), "eq.owner");
	assert.equal(url.searchParams.get("id"), "eq.existing");
	assert.equal(url.searchParams.has("planner_year"), false);
	const { updated_at: updatedAt, ...fields } = body;
	assert.ok(Number.isFinite(Date.parse(updatedAt)));
	assert.deepEqual(fields, {
		card_id: "card-2",
		name: "Laptop",
		monthly: 1200.5,
		start_month: "2026-12-01",
		end_month: "2027-03-01",
	});
});

test("still creates a new installment with a zero monthly payment", async () => {
	const requests = [];
	const supabase = createBrowserClient("https://example.test", "publishable-test-key", {
		isSingleton: false,
		global: {
			fetch(input, init) {
				const body = JSON.parse(init.body);
				requests.push({ method: init.method, body });
				return Promise.resolve(Response.json(body));
			},
		},
	});

	const saved = await savePlannerInstallment(supabase, {
		...installmentEdit,
		id: "new",
		editing: false,
		form: { ...installmentEdit.form, monthly: "0" },
	});
	assert.equal(requests.length, 1);
	assert.equal(requests[0].method, "POST");
	assert.equal(saved.id, "new");
	assert.equal(saved.user_id, "owner");
	assert.equal(saved.planner_year, 2027);
	assert.equal(saved.monthly, 0);
});

test("rejects a reversed installment payment window before saving", async () => {
	await assert.rejects(
		() =>
			savePlannerInstallment(null, {
				...installmentEdit,
				form: { ...installmentEdit.form, endMonth: "2026-11" },
			}),
		/End month must be on or after start month/u,
	);
});

test("reports a missing installment instead of treating a zero-row update as saved", async () => {
	const supabase = createBrowserClient("https://example.test", "publishable-test-key", {
		isSingleton: false,
		global: {
			fetch() {
				return Promise.resolve(
					Response.json(
						{ code: "PGRST116", message: "Cannot coerce the result to a single JSON object" },
						{ status: 406 },
					),
				);
			},
		},
	});

	await assert.rejects(
		() => savePlannerInstallment(supabase, installmentEdit),
		/Installment no longer exists/u,
	);
});
