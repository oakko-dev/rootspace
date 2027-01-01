import assert from "node:assert/strict";
import test from "node:test";
import {
	calculateAnnualTotals,
	calculateCardTotals,
	calculateDashboardTotals,
	installmentMonthBounds,
	installmentIsComplete,
	installmentProgress,
	monthsBetween,
	monthIsActive,
	normalizeMonthlyValues,
} from "./financial-planner.js";

test("normalizes monthly values to twelve numeric months", () => {
	assert.deepEqual(normalizeMonthlyValues([10, 20]), [10, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
	assert.equal(normalizeMonthlyValues(null, 5).length, 12);
});

test("builds inclusive month ranges across calendar years", () => {
	assert.deepEqual(
		monthsBetween("2026-08", "2027-02").map((item) => item.key),
		["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"],
	);
	assert.deepEqual(
		installmentMonthBounds({ start_month: "2026-08-01", end_month: "2027-02-01" }, 2027),
		{
			startMonth: 0,
			endMonth: 1,
			active: true,
		},
	);
});

test("does not complete a cross-year installment when only the first year is paid", () => {
	const paid = new Map([
		["2026-08", true],
		["2026-09", true],
		["2026-10", true],
		["2026-11", true],
		["2026-12", true],
		["2027-01", false],
		["2027-02", false],
	]);
	assert.equal(
		installmentIsComplete({ start_month: "2026-08-01", end_month: "2027-02-01" }, paid),
		false,
	);
});

test("completes a cross-year installment using card payments and legacy history", () => {
	const installment = { start_month: "2026-12-01", end_month: "2027-02-01" };
	const legacyPayments = new Map([["2026-12", true]]);
	const cardPayments = new Map([
		["2027-01", true],
		["2027-02", true],
	]);

	assert.equal(installmentIsComplete(installment, legacyPayments, cardPayments), true);
	cardPayments.set("2026-12", false);
	assert.equal(installmentIsComplete(installment, legacyPayments, cardPayments), false);
});

test("does not show an installment in the same month of an inactive year", () => {
	const [card] = calculateDashboardTotals(
		[{ id: "card-1", name: "Firstchoice" }],
		[{ id: "loan-1", cardId: "card-1", monthly: 100, startMonth: 0, endMonth: 0, active: false }],
		0,
	);
	assert.equal(card.items.length, 0);
	assert.equal(card.expected, 0);
});

test("uses one card-level payment status for all installments", () => {
	const [card] = calculateDashboardTotals(
		[{ id: "card-1", name: "Firstchoice" }],
		[
			{ id: "loan-1", cardId: "card-1", monthly: 100, startMonth: 0, endMonth: 0 },
			{ id: "loan-2", cardId: "card-1", monthly: 50, startMonth: 0, endMonth: 0 },
		],
		0,
		new Map([["card-1", true]]),
	);
	assert.equal(card.items.length, 2);
	assert.equal(card.paid, 150);
	assert.equal(card.cardPaid, true);
});

test("counts legacy payments in Dashboard until the card has an explicit status", () => {
	const cards = [{ id: "card-1" }];
	const installments = [
		{ cardId: "card-1", monthly: 100, paidMonths: [true] },
		{ cardId: "card-1", monthly: 50, paidMonths: [false] },
	];
	const [legacy] = calculateDashboardTotals(cards, installments, 0);
	const [unpaid] = calculateDashboardTotals(cards, installments, 0, new Map([["card-1", false]]));

	assert.equal(legacy.expected, 150);
	assert.equal(legacy.paid, 100);
	assert.equal(legacy.cardPaid, false);
	assert.equal(unpaid.paid, 0);
});

test("calculates annual cash flow from income, deductions, expenses, and installments", () => {
	const totals = calculateAnnualTotals({
		income: [{ monthly: 100, plan: [100, 200] }],
		deductions: [{ monthly: 10 }],
		expenses: [{ amount: 20, plan: [20, 30], actual: [15, 40] }],
		installments: [{ monthly: 25, startMonth: 0, endMonth: 1 }],
	});
	assert.deepEqual(totals.netPlan.slice(0, 3), [45, 135, 70]);
	assert.deepEqual(totals.netActual.slice(0, 2), [50, 125]);
});

test("calculates card totals only for active installment months", () => {
	const [card] = calculateCardTotals(
		[{ id: "card-1", name: "Firstchoice" }],
		[{ cardId: "card-1", monthly: 100, startMonth: 1, endMonth: 2 }],
	);
	assert.deepEqual(card.monthly.slice(0, 4), [0, 100, 100, 0]);
	assert.equal(monthIsActive({ startMonth: 1, endMonth: 2 }, 2), true);
});

test("uses the same monthly override and fallback in Planner and Dashboard", () => {
	const cards = [{ id: "card-1" }];
	const installments = [
		{ cardId: "card-1", monthly: 100, monthlyPlan: [120, 0], startMonth: 0, endMonth: 2 },
	];
	const [card] = calculateCardTotals(cards, installments);
	const annual = calculateAnnualTotals({ installments });
	const dashboard = [0, 1, 2].map(
		(month) => calculateDashboardTotals(cards, installments, month)[0].expected,
	);

	assert.deepEqual(annual.installments.slice(0, 4), [120, 0, 100, 0]);
	assert.deepEqual(annual.netPlan.slice(0, 3), [-120, 0, -100]);
	assert.deepEqual(card.monthly.slice(0, 3), [120, 0, 100]);
	assert.deepEqual(dashboard, [120, 0, 100]);
});

test("calculates dashboard totals from variable monthly amounts and payment status", () => {
	const [card] = calculateDashboardTotals(
		[{ id: "card-1", name: "Firstchoice" }],
		[
			{
				id: "loan-1",
				cardId: "card-1",
				monthly: 100,
				monthlyPlan: [80, 120],
				paidMonths: [true, false],
				startMonth: 0,
				endMonth: 1,
			},
		],
		1,
	);
	assert.equal(card.expected, 120);
	assert.equal(card.paid, 0);
	assert.equal(card.items[0].month.amount, 120);
});

test("finds the installment number for a month across years", () => {
	const item = { start_month: "2025-11-01", end_month: "2026-08-01" };
	assert.deepEqual(installmentProgress(item, 2025, 10), { current: 1, total: 10 });
	assert.deepEqual(installmentProgress(item, 2026, 2), { current: 5, total: 10 });
	assert.equal(installmentProgress(item, 2026, 9), null);
});
