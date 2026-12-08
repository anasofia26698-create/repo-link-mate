REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
DROP POLICY IF EXISTS "Dashboard month totals are readable" ON public.purchase_month_accounting;