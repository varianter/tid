-- Reporting tools read time_entries_export, and nothing else, through tid_export_reader. The grant has
-- to come from the view's owner, which is the role running migrations. In Azure, an admin creates the
-- role beforehand (infrastructure-as-code: seed-powerbi-reader.sh), because tid's own login can't create
-- roles; locally the migrator can, so it creates the role itself.
do $$
begin
  if not exists (select from pg_roles where rolname = 'tid_export_reader') then
    if not exists (select from pg_roles where rolname = current_user and (rolsuper or rolcreaterole)) then
      raise exception 'Role tid_export_reader is missing. Run seed-powerbi-reader.sh in infrastructure-as-code first.';
    end if;
    create role tid_export_reader nologin;
  end if;
end
$$;--> statement-breakpoint
grant select on time_entries_export to tid_export_reader;
