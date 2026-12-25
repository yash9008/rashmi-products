-- Delivery Person Settlement Model (additive, idempotent)
-- Cash/UPI change given from own pocket + Pouch vs GPay reimbursement + personal UPI expenses.
alter table public.ledger_entries
  add column if not exists change_given numeric;

alter table public.ledger_entries
  add column if not exists change_given_mode text;

alter table public.ledger_entries
  add column if not exists change_reimburse_mode text;

alter table public.ledger_entries
  add column if not exists personal_upi boolean;

notify pgrst, 'reload schema';
