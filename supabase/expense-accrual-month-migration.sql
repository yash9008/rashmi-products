-- Optional "For month" on expenses: cash still leaves the pouch on the payment
-- date, while the P&L counts the expense in its assigned YYYY-MM month.
-- Additive and idempotent — safe to run multiple times.
alter table public.ledger_entries
  add column if not exists accrual_month text;

notify pgrst, 'reload schema';
