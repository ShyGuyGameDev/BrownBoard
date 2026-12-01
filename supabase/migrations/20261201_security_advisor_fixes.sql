-- =====================================================================
-- Fixes from the Supabase security and performance advisors (2026-12-01).
--
-- Before running: set SUPABASE_SERVICE_ROLE_KEY on Vercel (api/analytics.ts now reads the
-- visit totals with it). Until it is set, /analytics still loads but without the visits section.
--
-- Left as is on purpose (the advisor keeps warning about these):
--   * room_invite_info, username_sign_in_method: the signed-out invite and sign-in screens call them.
--   * track_visit: every page load calls it with the anon key; it only takes clamped totals.
--   * Signed-in RPCs (join_room, rename_room, ...): each checks auth.uid() / room membership itself.
--   * "Anonymous access" policies: guests are anonymous sign-ins and need the same room access.
--
-- Safe to re-run.
-- =====================================================================

-- Only /api/analytics reads the totals, from the server. Nobody calls it from a browser.
revoke execute on function public.site_visit_stats(int) from public, anon, authenticated;
grant execute on function public.site_visit_stats(int) to service_role;

-- The browser always sends the anon key, signed in or not, so `authenticated` never needs this.
revoke execute on function public.track_visit(uuid, int, int, text, text, text) from authenticated;

-- Not used by the app. Left callable, it let anyone check which usernames exist.
revoke execute on function public.username_available(text) from public, anon, authenticated;

-- Two identical indexes on task_options(room_id), both made outside the migrations. Keep one.
drop index if exists public.task_options_room_idx;
