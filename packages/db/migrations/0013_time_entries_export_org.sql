-- The reporting import reads only this view, so the export also names each organization by slug and
-- country. Postgres only lets a replaced view add columns at the end, so the select from
-- 0012_time_entries_export_ids.sql is repeated unchanged before them. Replacing the view keeps the
-- select granted to tid_export_reader.
create or replace view time_entries_export as
select
  organizations.legal_name                           as account_name,
  entry.spent_on                                     as spent_date,
  extract(year from entry.spent_on)::int             as spent_year,
  extract(month from entry.spent_on)::int            as spent_month,
  users.email                                        as user_email,
  users.name                                         as user_name,
  clients.name                                       as client_name,
  projects.code                                      as project_code,
  projects.name                                      as project_name,
  tasks.name                                         as task_name,
  projects.billing <> 'non_billable'                 as billable,
  hours.hours,
  hours.billable_hours,
  hours.billable_base_hours,
  -- The rate locked on the entry. Assumes a currency with two decimals. Only hourly projects
  -- have an amount, even if a rate slipped onto another project's entry.
  (hours.rate / 100.0)::numeric(18, 2)               as billable_rate,
  round(hours.billable_hours * hours.rate / 100.0, 2) as amount,
  to_char(entry.spent_on, 'IYYYIW')::int             as spent_year_week,
  organizations.id                                   as org_id,
  entry.id                                           as entry_id,
  users.id                                           as user_id,
  clients.id                                         as client_id,
  projects.id                                        as project_id,
  tasks.id                                           as task_id,
  organizations.slug                                 as org_slug,
  organizations.country                              as org_country
from time_entries entry
join users         on users.id = entry.user_id
-- Reported under the user's organization, which did the work.
join organizations on organizations.id = users.org_id
join tasks         on tasks.id = entry.task_id
join projects      on projects.id = tasks.project_id
join clients       on clients.id = projects.client_id
cross join lateral (
  select
    round(entry.minutes / 60.0, 2) as hours,
    case when projects.billing <> 'non_billable' then round(entry.minutes / 60.0, 2) else 0 end
      as billable_hours,
    case when projects.counts_toward_billable_base then round(entry.minutes / 60.0, 2) else 0 end
      as billable_base_hours,
    case when projects.billing = 'hourly' then entry.rate end as rate
) hours;
