-- Save the annual plan as one transaction without replacing payment history.
begin;

create or replace function public.save_financial_plan(plan_year integer, plan jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  year_start date;
  next_year_start date;
begin
  if owner_id is null then
    raise exception 'Sign in to save a financial plan' using errcode = '42501';
  end if;
  if plan_year is null
    or jsonb_typeof(plan -> 'income') is distinct from 'array'
    or jsonb_typeof(plan -> 'deductions') is distinct from 'array'
    or jsonb_typeof(plan -> 'expenses') is distinct from 'array'
    or jsonb_typeof(plan -> 'removed') is distinct from 'object' then
    raise exception 'Invalid financial plan' using errcode = '22023';
  end if;

  year_start := make_date(plan_year, 1, 1);
  next_year_start := make_date(plan_year + 1, 1, 1);
  perform pg_advisory_xact_lock(hashtext(owner_id::text), plan_year);

  insert into public.financial_planner_income (user_id, id, planner_year, name, notes, monthly)
  select owner_id, item.id, plan_year, item.name, coalesce(item.notes, ''), item.plan
  from jsonb_to_recordset(plan -> 'income') as item(id text, name text, notes text, plan jsonb)
  on conflict (user_id, id, planner_year) do update
  set name = excluded.name, notes = excluded.notes, monthly = excluded.monthly, updated_at = now();

  insert into public.financial_planner_deductions (user_id, id, planner_year, name, notes, monthly)
  select owner_id, item.id, plan_year, item.name, coalesce(item.notes, ''), item.plan
  from jsonb_to_recordset(plan -> 'deductions') as item(id text, name text, notes text, plan jsonb)
  on conflict (user_id, id) do update
  set name = excluded.name, notes = excluded.notes, monthly = excluded.monthly, updated_at = now()
  where financial_planner_deductions.planner_year = excluded.planner_year;

  with expense_input as (
    select item.*
    from jsonb_to_recordset(plan -> 'expenses')
      as item(id text, name text, notes text, expense_type text, icon text, plan jsonb)
  ), saved_expenses as (
    insert into public.financial_planner_expenses (user_id, id, planner_year, name, notes, amount, expense_type, icon)
    select owner_id, item.id, plan_year, item.name, coalesce(item.notes, ''),
      coalesce((item.plan ->> 0)::numeric, 0), coalesce(item.expense_type, 'essential'),
      coalesce(item.icon, 'HelpCircle')
    from expense_input item
    on conflict (user_id, id) do update
    set name = excluded.name, notes = excluded.notes, amount = excluded.amount,
      expense_type = excluded.expense_type, icon = excluded.icon, updated_at = now()
    where financial_planner_expenses.planner_year = excluded.planner_year
    returning id
  )
  insert into public.financial_planner_expense_months (user_id, item_id, planner_year, planner_month, planned_amount)
  select owner_id, item.id, plan_year, month.number, coalesce(month.amount::numeric, 0)
  from expense_input item
  join saved_expenses using (id)
  cross join lateral jsonb_array_elements_text(item.plan) with ordinality as month(amount, number)
  on conflict (user_id, item_id, planner_year, planner_month) do update
  set planned_amount = excluded.planned_amount, updated_at = now();

  -- Only remove rows the user explicitly removed. Installment dates, not the
  -- year the installment was entered in, determine which plan can remove it.
  delete from public.financial_planner_income
  where user_id = owner_id and planner_year = plan_year
    and id in (select jsonb_array_elements_text(plan #> '{removed,income}'));

  delete from public.financial_planner_deductions
  where user_id = owner_id and planner_year = plan_year
    and id in (select jsonb_array_elements_text(plan #> '{removed,deductions}'));

  delete from public.financial_planner_expenses
  where user_id = owner_id and planner_year = plan_year
    and id in (select jsonb_array_elements_text(plan #> '{removed,expenses}'));

  delete from public.financial_planner_installments
  where user_id = owner_id and start_month < next_year_start and end_month >= year_start
    and id in (select jsonb_array_elements_text(plan #> '{removed,installments}'));
end;
$$;

revoke execute on function public.save_financial_plan(integer, jsonb) from public, anon;
grant execute on function public.save_financial_plan(integer, jsonb) to authenticated;

commit;
