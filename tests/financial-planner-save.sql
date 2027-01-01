-- Run on a disposable database after the planner schema and migrations.
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-000000000002');

insert into public.financial_planner_cards (user_id, id, name) values
  ('00000000-0000-0000-0000-000000000001', 'card', 'Card');
insert into public.financial_planner_installments
  (user_id, id, planner_year, card_id, name, monthly, start_month, end_month)
values
  ('00000000-0000-0000-0000-000000000001', 'keep', 2026, 'card', 'Keep', 100, '2026-12-01', '2027-02-01'),
  ('00000000-0000-0000-0000-000000000001', 'remove', 2026, 'card', 'Remove', 100, '2026-12-01', '2027-02-01'),
  ('00000000-0000-0000-0000-000000000001', 'past', 2026, 'card', 'Past', 100, '2026-01-01', '2026-02-01');
insert into public.financial_planner_installment_months
  (user_id, installment_id, planner_year, planner_month, amount, paid)
values ('00000000-0000-0000-0000-000000000001', 'keep', 2027, 1, 120, true);
insert into public.financial_planner_card_months (user_id, card_id, planner_year, planner_month, paid)
values ('00000000-0000-0000-0000-000000000001', 'card', 2027, 1, true);

insert into public.financial_planner_income (user_id, id, planner_year, name, monthly) values
  ('00000000-0000-0000-0000-000000000001', 'salary', 2027, 'Salary', '[100]'),
  ('00000000-0000-0000-0000-000000000001', 'salary', 2026, 'Salary', '[90]'),
  ('00000000-0000-0000-0000-000000000001', 'bonus', 2027, 'Bonus', '[50]'),
  ('00000000-0000-0000-0000-000000000002', 'salary', 2027, 'Salary', '[999]');
insert into public.financial_planner_income_actuals
  (user_id, income_id, planner_year, planner_month, amount)
values ('00000000-0000-0000-0000-000000000001', 'salary', 2027, 1, 97);
insert into public.financial_planner_expenses (user_id, id, planner_year, name, amount)
values ('00000000-0000-0000-0000-000000000001', 'rent', 2027, 'Rent', 100);
insert into public.financial_planner_expense_months
  (user_id, item_id, planner_year, planner_month, planned_amount, actual_amount)
values ('00000000-0000-0000-0000-000000000001', 'rent', 2027, 1, 100, 95);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';

do $$
begin
  begin
    perform public.save_financial_plan(2027, '{
      "income": [{"id":"salary","name":"Salary","plan":[200]}],
      "deductions": [{"id":"tax","name":"Tax","plan":[25]}],
      "expenses": [{"id":"rent","name":"Rent","plan":[110,10000000000]}],
      "removed":{"income":["bonus"],"installments":["remove"]}
    }');
    raise exception 'An invalid expense month should fail the save';
  exception when numeric_value_out_of_range then
    null;
  end;
  assert (select monthly from public.financial_planner_income where id = 'salary' and planner_year = 2027)
    is not distinct from '[100]'::jsonb, 'Failed save changed income';
  assert not exists (select from public.financial_planner_deductions where id = 'tax'), 'Failed save created a deduction';
  assert (select amount from public.financial_planner_expenses where id = 'rent')
    is not distinct from 100, 'Failed save changed expense';
  assert exists (select from public.financial_planner_income where id = 'bonus'), 'Failed save deleted income';
  assert exists (select from public.financial_planner_installments where id = 'remove'), 'Failed save removed installment';
end;
$$;

do $$
declare
  payload jsonb := '{
    "income":[{"id":"salary","name":"Salary","plan":[200],"user_id":"00000000-0000-0000-0000-000000000002"}],
    "deductions":[{"id":"tax","name":"Tax","plan":[25]}],
    "expenses":[{"id":"rent","name":"Rent","plan":[110,120]}],
    "removed":{"income":["bonus"],"installments":["remove","past"]}
  }';
begin
  perform public.save_financial_plan(2027, payload);
  perform public.save_financial_plan(2027, payload);

  assert (select monthly from public.financial_planner_income where id = 'salary' and planner_year = 2027)
    is not distinct from '[200]'::jsonb, 'Save did not update income';
  assert (select monthly from public.financial_planner_income where id = 'salary' and planner_year = 2026)
    is not distinct from '[90]'::jsonb, 'Save changed a different year';
  assert (select amount from public.financial_planner_income_actuals where income_id = 'salary')
    is not distinct from 97, 'Save discarded recorded income';
  assert (select monthly from public.financial_planner_deductions where id = 'tax')
    is not distinct from '[25]'::jsonb, 'Save did not create deduction';
  assert (select planned_amount = 110 and actual_amount = 95 from public.financial_planner_expense_months
    where item_id = 'rent' and planner_month = 1) is true, 'Save did not preserve the actual expense';
  assert (select planned_amount from public.financial_planner_expense_months
    where item_id = 'rent' and planner_month = 2) is not distinct from 120, 'Save did not create expense month';
  assert not exists (select from public.financial_planner_income where id = 'bonus'), 'Save did not delete removed income';
  assert not exists (select from public.financial_planner_installments where id = 'remove'), 'Save did not delete removed cross-year installment';
  assert exists (select from public.financial_planner_installments where id = 'past'), 'Save removed an out-of-year installment';
  assert (select planner_year from public.financial_planner_installments where id = 'keep')
    is not distinct from 2026, 'Save moved an installment to another year';
  assert (select amount = 120 and paid from public.financial_planner_installment_months
    where installment_id = 'keep') is true, 'Save discarded the override or legacy paid status';
  assert (select paid from public.financial_planner_card_months where card_id = 'card') is true,
    'Save discarded card payment status';
end;
$$;

reset role;

do $$
begin
  assert not has_function_privilege('anon', 'public.save_financial_plan(integer,jsonb)', 'execute'),
    'Anonymous users can execute the save function';
  assert (select monthly from public.financial_planner_income
    where user_id = '00000000-0000-0000-0000-000000000002' and id = 'salary')
    is not distinct from '[999]'::jsonb, 'Save changed another user''s plan';
end;
$$;

rollback;
