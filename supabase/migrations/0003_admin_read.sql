-- Yunhai: let the server's secret key (service_role) read accounts data for the admin panel.
-- The secret key is only used on the server, after the admin password and admin email checks.
-- (0001 granted these tables to signed-in users only, and this project doesn't auto-grant.)
grant select, insert, update, delete on public.bookmarks, public.watch_history to service_role;
