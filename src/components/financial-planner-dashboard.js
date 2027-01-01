"use client";

import { Check, ChevronLeft, ChevronRight, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
	calculateDashboardTotals,
	installmentMonthBounds,
	installmentIsComplete,
	installmentProgress,
	PLANNER_MONTHS,
} from "@/lib/financial-planner";
import { loadPlannerMonths } from "@/lib/financial-planner-data";
import { formatMoneyInput } from "@/lib/money-input";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const MONTH_TABLE = "financial_planner_installment_months";
const YEAR_TABLE = "financial_planner_installments";
const CARD_TABLE = "financial_planner_cards";
const CARD_MONTH_TABLE = "financial_planner_card_months";

function amount(value) {
	return `฿${formatMoneyInput(value)}`;
}

function monthKey(year, month) {
	return `${year}-${String(month).padStart(2, "0")}`;
}

function indexHistory(rows, idColumn, value) {
	const result = new Map();
	for (const row of rows) {
		const id = row[idColumn];
		const months = result.get(id) || new Map();
		months.set(monthKey(row.planner_year, row.planner_month), value(row));
		result.set(id, months);
	}
	return result;
}

export default function FinancialPlannerDashboard() {
	const [supabase, setSupabase] = useState(() => createSupabaseBrowserClient());
	void setSupabase;
	const [user, setUser] = useState(null);
	const [month, setMonth] = useState(new Date().getMonth());
	const [year, setYear] = useState(new Date().getFullYear());
	const [cards, setCards] = useState([]);
	const [installments, setInstallments] = useState([]);
	const [cardPayments, setCardPayments] = useState(new Map());
	const [showCompleted, setShowCompleted] = useState(false);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(null);
	const [error, setError] = useState("");

	useEffect(() => {
		let active = true;
		async function load() {
			try {
				const auth = await supabase.auth.getUser();
				if (auth.error || !auth.data.user) {
					throw new Error("You must be logged in to view the dashboard.");
				}
				const [cardResult, installmentResult, monthResult, cardMonthResult] = await Promise.all([
					supabase.from(CARD_TABLE).select("*").eq("user_id", auth.data.user.id).order("name"),
					supabase.from(YEAR_TABLE).select("*").eq("user_id", auth.data.user.id),
					loadPlannerMonths(supabase, MONTH_TABLE, auth.data.user.id, "installment_id"),
					loadPlannerMonths(supabase, CARD_MONTH_TABLE, auth.data.user.id, "card_id"),
				]);
				if (cardResult.error) {
					throw cardResult.error;
				}
				if (installmentResult.error) {
					throw installmentResult.error;
				}
				for (const { error: monthError } of [monthResult, cardMonthResult]) {
					if (monthError && !["PGRST205", "42P01"].includes(monthError.code)) {
						throw monthError;
					}
				}
				if (active) {
					const monthRows = monthResult.data || [];
					const monthly = indexHistory(monthRows, "installment_id", (row) => row);
					const legacyPayments = indexHistory(monthRows, "installment_id", (row) => row.paid);
					setUser(auth.data.user);
					setCards(cardResult.data || []);
					setInstallments(
						(installmentResult.data || []).map((item) => ({
							...item,
							cardId: item.card_id,
							monthRows: monthly.get(item.id),
							legacyPayments: legacyPayments.get(item.id),
						})),
					);
					setCardPayments(indexHistory(cardMonthResult.data || [], "card_id", (row) => row.paid));
				}
			} catch (loadError) {
				if (active) {
					setError(loadError instanceof Error ? loadError.message : "Unable to load dashboard.");
				}
			} finally {
				if (active) {
					setLoading(false);
				}
			}
		}
		load();
		return () => {
			active = false;
		};
	}, [supabase]);

	const scheduledInstallments = useMemo(
		() =>
			installments.map((item) => ({
				...item,
				...installmentMonthBounds(item, year),
				completed: installmentIsComplete(item, item.legacyPayments, cardPayments.get(item.cardId)),
				monthlyPlan: PLANNER_MONTHS.map(
					(_, index) => item.monthRows?.get(monthKey(year, index + 1))?.amount,
				),
				paidMonths: PLANNER_MONTHS.map((_, index) =>
					item.legacyPayments?.get(monthKey(year, index + 1)),
				),
			})),
		[installments, cardPayments, year],
	);
	const groups = useMemo(() => {
		const key = monthKey(year, month + 1);
		const paidCards = new Map(cards.map((card) => [card.id, cardPayments.get(card.id)?.get(key)]));
		return calculateDashboardTotals(cards, scheduledInstallments, month, paidCards);
	}, [cards, scheduledInstallments, month, year, cardPayments]);
	const expected = groups.reduce((sum, card) => sum + card.expected, 0);
	const paid = groups.reduce((sum, card) => sum + card.paid, 0);
	const visibleCards = groups
		.map((card) => ({
			...card,
			items: card.items.filter((item) => showCompleted || !item.completed),
		}))
		.filter((card) => card.items.length > 0);

	async function updateCard(card, nextPaid) {
		if (!user || saving) {
			return;
		}
		const key = `${card.id}:${year}:${month + 1}`;
		setSaving(key);
		setError("");
		const payload = {
			user_id: user.id,
			card_id: card.id,
			planner_year: year,
			planner_month: month + 1,
			paid: nextPaid,
			updated_at: new Date().toISOString(),
		};
		const result = await supabase.from(CARD_MONTH_TABLE).upsert(payload);
		if (result.error) {
			setError(result.error.message);
		} else {
			setCardPayments((current) =>
				new Map(current).set(
					card.id,
					new Map(current.get(card.id)).set(monthKey(year, month + 1), payload.paid),
				),
			);
		}
		setSaving(null);
	}

	if (loading) {
		return <Card className="p-5 text-sm text-muted-foreground">Loading dashboard...</Card>;
	}
	if (error && !cards.length) {
		return <Alert variant="destructive">{error}</Alert>;
	}
	return (
		<div className="space-y-6">
			{error ? <Alert variant="destructive">{error}</Alert> : null}
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-2">
					<Button
						variant="outline"
						size="icon"
						aria-label="Previous month"
						onClick={() => (month === 0 ? (setMonth(11), setYear(year - 1)) : setMonth(month - 1))}
					>
						<ChevronLeft />
					</Button>
					<h2 className="min-w-36 text-center text-xl font-semibold">
						{PLANNER_MONTHS[month]} {year}
					</h2>
					<Button
						variant="outline"
						size="icon"
						aria-label="Next month"
						onClick={() => (month === 11 ? (setMonth(0), setYear(year + 1)) : setMonth(month + 1))}
					>
						<ChevronRight />
					</Button>
				</div>
				<Button variant="ghost" onClick={() => setShowCompleted((value) => !value)}>
					{showCompleted ? <EyeOff /> : <Eye />}{" "}
					{showCompleted ? "Hide completed" : "Show completed"}
				</Button>
			</div>
			<div className="grid gap-3 sm:grid-cols-3">
				<Card>
					<CardContent className="p-4">
						<p className="text-xs text-muted-foreground">Expected this month</p>
						<p className="mt-1 text-2xl font-semibold">{amount(expected)}</p>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="p-4">
						<p className="text-xs text-muted-foreground">Paid</p>
						<p className="mt-1 text-2xl font-semibold text-emerald-300">{amount(paid)}</p>
					</CardContent>
				</Card>
				<Card>
					<CardContent className="p-4">
						<p className="text-xs text-muted-foreground">Remaining</p>
						<p className="mt-1 text-2xl font-semibold text-violet-300">{amount(expected - paid)}</p>
					</CardContent>
				</Card>
			</div>
			{visibleCards.map((card) => (
				<Card key={card.id}>
					<CardHeader className="border-b border-border/70 bg-secondary/20">
						<CardTitle className="flex flex-wrap items-center justify-between gap-3">
							<span>{card.name}</span>
							<div className="flex items-center gap-2">
								<Badge variant="secondary">{amount(card.expected)}</Badge>
								<Button
									variant={card.cardPaid ? "secondary" : "outline"}
									disabled={saving !== null}
									onClick={() => updateCard(card, !card.cardPaid)}
								>
									{saving === `${card.id}:${year}:${month + 1}` ? (
										<LoaderCircle className="animate-spin" />
									) : card.cardPaid ? (
										<>
											<Check /> Paid
										</>
									) : (
										"Mark paid"
									)}
								</Button>
							</div>
						</CardTitle>
					</CardHeader>
					<CardContent className="space-y-3 p-4">
						{card.items.map((entry) => {
							const item = entry;
							const progress = installmentProgress(item, year, month);
							return (
								<div
									key={item.id}
									className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
								>
									<div>
										<p className="font-medium">{item.name}</p>
										<p className="text-xs text-muted-foreground">
											{progress
												? `Installment ${progress.current} of ${progress.total} · ${PLANNER_MONTHS[month]} ${year}`
												: `${PLANNER_MONTHS[month]} ${year}`}
										</p>
									</div>
									<p className="font-semibold tabular-nums">{amount(item.month.amount)}</p>
								</div>
							);
						})}
					</CardContent>
				</Card>
			))}
			{visibleCards.length ? null : (
				<Card>
					<CardContent className="p-8 text-center text-sm text-muted-foreground">
						{groups.some((card) => card.items.length)
							? "All installments for this month are hidden. Select Show completed to view them."
							: "No installments planned for this month."}
					</CardContent>
				</Card>
			)}
		</div>
	);
}
