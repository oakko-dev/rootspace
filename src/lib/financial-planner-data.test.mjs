import assert from "node:assert/strict";
import test from "node:test";
import { createBrowserClient } from "@supabase/ssr";
import { loadPlannerMonths } from "./financial-planner-data.js";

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
