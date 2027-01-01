import { parseMoneyInput } from "./money-input.js";

export const PLANNER_INSTALLMENTS_TABLE = "financial_planner_installments";

const MONTH_PAGE_SIZE = 500;
const MONTH_KEY = /^\d{4}-(?:0[1-9]|1[0-2])$/u;

export async function loadPlannerMonths(supabase, table, userId, idColumn, year) {
	const rows = [];
	let total;
	do {
		const options = total === undefined ? { count: "exact" } : undefined;
		let query = supabase.from(table).select("*", options).eq("user_id", userId);
		if (year !== undefined) {
			query = query.eq("planner_year", year);
		}
		// oxlint-disable-next-line no-await-in-loop -- The next offset depends on the server's actual page size.
		const { count, data, error } = await query
			.order(idColumn)
			.order("planner_year")
			.order("planner_month")
			.range(rows.length, rows.length + MONTH_PAGE_SIZE - 1);
		if (error) {
			return { data: null, error };
		}
		if (data.length === 0) {
			break;
		}
		rows.push(...data);
		total = count ?? total;
	} while (total === undefined || rows.length < total);
	return { data: rows, error: null };
}

export async function savePlannerInstallment(supabase, { userId, id, year, editing, form }) {
	const { cardId, startMonth, endMonth } = form;
	const name = form.name.trim();
	const monthly = parseMoneyInput(form.monthly);
	if (!name || !cardId) {
		throw new Error("Enter a name and choose a card.");
	}
	if (monthly === null) {
		throw new Error("Enter a valid monthly payment.");
	}
	if (!MONTH_KEY.test(startMonth) || !MONTH_KEY.test(endMonth)) {
		throw new Error("Choose a start and end month.");
	}
	if (startMonth > endMonth) {
		throw new Error("End month must be on or after start month.");
	}

	const values = {
		card_id: cardId,
		name,
		monthly,
		start_month: `${startMonth}-01`,
		end_month: `${endMonth}-01`,
		updated_at: new Date().toISOString(),
	};
	const table = supabase.from(PLANNER_INSTALLMENTS_TABLE);
	const query = editing
		? table.update(values).eq("user_id", userId).eq("id", id)
		: table.insert({ ...values, user_id: userId, id, planner_year: year });
	const { data, error } = await query.select().single();
	if (error) {
		throw new Error(
			editing && error.code === "PGRST116" ? "Installment no longer exists." : error.message,
		);
	}
	return data;
}
