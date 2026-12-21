-- Crew on a project can see each other's job email and phone, and open them from the app.
-- Rates stay out of this roster. Company contact rows stay excluded.

drop function if exists public.list_project_crew_roster(uuid);

create function public.list_project_crew_roster(p_project_id uuid)
returns table (
  id uuid,
  kind text,
  profile_id uuid,
  name text,
  role text,
  avatar_url text,
  booked_dates jsonb,
  email text,
  phone text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    pm.id,
    'member'::text,
    pm.profile_id,
    coalesce(nullif(btrim(pr.name), ''), 'Freelancer') as name,
    coalesce(
      nullif(btrim(pm.works_as), ''),
      (
        select nullif(btrim(ja.applied_role), '')
        from public.job_applications ja
        where ja.job_id = coalesce(p.job_id, p.id)
          and ja.freelancer_id = pm.profile_id
          and ja.status = 'accepted'
        limit 1
      ),
      case
        when j.category is not null and position(',' in j.category) = 0 then nullif(btrim(j.category), '')
        else null
      end,
      nullif(btrim(pr.headline), ''),
      nullif(btrim(fp.job_title), ''),
      nullif(btrim(pm.member_role), ''),
      'Crew'
    ) as role,
    nullif(btrim(pr.avatar_url), '') as avatar_url,
    pm.booked_dates,
    coalesce(
      nullif(btrim(pm.contact_email), ''),
      nullif(btrim(pr.email), '')
    ) as email,
    nullif(btrim(pm.contact_phone), '') as phone
  from public.project_members pm
  left join public.profiles pr on pr.id = pm.profile_id
  left join public.freelancer_profiles fp on fp.id = pm.profile_id
  left join public.projects p on p.id = pm.project_id
  left join public.jobs j on j.id = coalesce(p.job_id, p.id)
  where pm.project_id = p_project_id
    and lower(coalesce(pm.member_role, '')) <> 'company'
    and public.user_in_project(p_project_id, auth.uid())
  union all
  select
    m.id,
    'manual'::text,
    null::uuid,
    coalesce(nullif(btrim(m.name), ''), 'Crew') as name,
    coalesce(
      nullif(btrim(m.works_as), ''),
      case
        when j.category is not null and position(',' in j.category) = 0 then nullif(btrim(j.category), '')
        else null
      end,
      nullif(btrim(m.member_role), ''),
      'Crew'
    ) as role,
    null::text as avatar_url,
    m.booked_dates,
    nullif(btrim(m.email), '') as email,
    nullif(btrim(m.phone), '') as phone
  from public.project_manual_crew m
  left join public.projects p on p.id = m.project_id
  left join public.jobs j on j.id = coalesce(p.job_id, p.id)
  where m.project_id = p_project_id
    and m.claimed_profile_id is null
    and public.user_in_project(p_project_id, auth.uid())
  order by name;
$$;

comment on function public.list_project_crew_roster(uuid) is
  'Crew roster for any project member. Role prefers works_as, the booked application or single job role, then headline, before member_role. Includes job email and phone. Omits rates.';

revoke all on function public.list_project_crew_roster(uuid) from public;
grant execute on function public.list_project_crew_roster(uuid) to authenticated;

notify pgrst, 'reload schema';
