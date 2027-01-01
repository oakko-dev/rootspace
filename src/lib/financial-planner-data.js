const MONTH_PAGE_SIZE = 500;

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
