-- =====================================================================
-- Owner controls and room stats.
--
--   Invites       rooms.invite_policy: 'anyone' (anyone with the link, as before), 'owner' (only
--                 the owner's link works: it carries rooms.invite_code), 'closed' (nobody new).
--   Email domains rooms.allowed_domains: when set, only accounts whose email is on one of these
--                 domains (or a subdomain) can join. Guests can't.
--   Lists         rooms.lists_owner_only: only the owner can add, rename, reorder, archive or
--                 delete lists (enforced by a trigger, so templates and every client obey it).
--   Stats         room_stats: the owner's view of the room's cards and history, for the Stats page.
--
-- These only apply to people joining from now on; everyone already in a room stays in it.
-- The invite code and allowed domains are only readable by the owner (room_access).
--
-- Run after 20261201_security_advisor_fixes.sql. Safe to re-run.
-- =====================================================================

alter table public.rooms
  add column if not exists invite_policy text not null default 'anyone',
  add column if not exists invite_code text not null
    default encode(extensions.gen_random_bytes(12), 'hex'),
  add column if not exists allowed_domains text[] not null default '{}',
  add column if not exists lists_owner_only boolean not null default false;

alter table public.rooms drop constraint if exists rooms_invite_policy_check;
alter table public.rooms add constraint rooms_invite_policy_check
  check (invite_policy in ('anyone', 'owner', 'closed'));
alter table public.rooms drop constraint if exists rooms_allowed_domains_check;
alter table public.rooms add constraint rooms_allowed_domains_check
  check (cardinality(allowed_domains) <= 10);

-- Members see the rules (to hide what they can't do); the code and domains stay private.
grant select (invite_policy, lists_owner_only) on public.rooms to authenticated;

-- The Stats page reads a room's history by room and time.
create index if not exists task_activity_room on public.task_activity (room_id, created_at desc);
create index if not exists task_comments_room_at on public.task_comments (room_id, created_at desc);

-- ---------------------------------------------------------------------
-- Joining
-- ---------------------------------------------------------------------

/** Is this account's email on one of the domains (or a subdomain of one)? No domains: yes. */
create or replace function private.email_domain_allowed(p_user uuid, p_domains text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select cardinality(coalesce(p_domains, '{}')) = 0 or exists (
    select 1
    from auth.users u
    cross join unnest(p_domains) as allowed(domain)
    where u.id = p_user
      and u.email is not null
      and (lower(split_part(u.email, '@', 2)) = allowed.domain
           or lower(split_part(u.email, '@', 2)) like '%.' || allowed.domain)
  );
$$;
revoke execute on function private.email_domain_allowed(uuid, text[]) from public, anon, authenticated;

-- join_room gains p_invite (the code in the owner's link). The one-argument version would make
-- calls ambiguous, so it goes; old clients calling with just p_room_id reach this one.
drop function if exists public.join_room(text);

/**
 * Join the room a share link points to. Same as 20261027_room_claims.sql, plus the owner's rules
 * for new people: invites (anyone / owner's link only / closed) and email domains. People already
 * in the room, and its owner, are never turned away by them.
 */
create or replace function public.join_room(p_room_id text, p_invite text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  r record;
  dn text;
  guest boolean;
  known boolean;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;

  -- Limits guessing room ids and invite codes.
  if (select count(*) from private.room_join_attempts
      where user_id = uid and at > now() - interval '10 minutes') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select id, name, allow_guests, created_by, invite_policy, invite_code, allowed_domains,
         lists_owner_only
  into r
  from public.rooms where id = p_room_id and not unnamed;
  if not found then
    insert into private.room_join_attempts (user_id) values (uid);
    if exists (select 1 from private.deleted_rooms where id = p_room_id) then
      return jsonb_build_object('ok', false, 'error', 'deleted');
    end if;
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  guest := private.is_guest(uid);
  if guest and not r.allow_guests then
    return jsonb_build_object('ok', false, 'error', 'guests_disabled');
  end if;

  known := r.created_by = uid or exists (
    select 1 from public.room_members m where m.room_id = r.id and m.user_id = uid
  );
  if not known then
    if r.invite_policy = 'closed' then
      return jsonb_build_object('ok', false, 'error', 'closed');
    end if;
    if r.invite_policy = 'owner' and p_invite is distinct from r.invite_code then
      insert into private.room_join_attempts (user_id) values (uid);
      return jsonb_build_object('ok', false, 'error', 'invite_required');
    end if;
    if cardinality(r.allowed_domains) > 0
       and (guest or not private.email_domain_allowed(uid, r.allowed_domains)) then
      return jsonb_build_object('ok', false, 'error', 'domain_not_allowed',
        'domains', to_jsonb(r.allowed_domains));
    end if;
  end if;

  dn := private.display_name_for(uid, r.id);
  insert into public.room_members (room_id, user_id, display_name, is_guest)
  values (r.id, uid, dn, guest)
  on conflict (room_id, user_id) do update
    set last_active_at = now(), display_name = excluded.display_name;

  return jsonb_build_object('ok', true, 'room_id', r.id, 'room_name', r.name, 'display_name', dn,
    'is_owner', private.is_room_owner(r.id), 'allow_guests', r.allow_guests, 'unnamed', false,
    'is_creator', r.created_by = uid, 'has_owner', not private.is_guest(r.created_by),
    'invite_policy', r.invite_policy, 'lists_owner_only', r.lists_owner_only);
end;
$$;

-- enter_room: same as 20261027_room_claims.sql, plus the room's invite and list rules.
create or replace function public.enter_room(p_room_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  dn text;
  r record;
begin
  if uid is null or not private.is_room_member(p_room_id) then
    return jsonb_build_object('ok', false, 'error', 'not_member');
  end if;
  select name, allow_guests, unnamed, created_by, invite_policy, lists_owner_only into r
  from public.rooms where id = p_room_id;
  if not r.allow_guests and private.is_guest(uid) then
    delete from public.room_members where room_id = p_room_id and user_id = uid;
    return jsonb_build_object('ok', false, 'error', 'guests_disabled');
  end if;
  dn := private.display_name_for(uid, p_room_id);
  update public.room_members set last_active_at = now(), display_name = dn
  where room_id = p_room_id and user_id = uid;
  return jsonb_build_object('ok', true, 'room_id', p_room_id, 'room_name', r.name, 'display_name', dn,
    'is_owner', private.is_room_owner(p_room_id), 'allow_guests', r.allow_guests,
    'unnamed', r.unnamed, 'is_creator', r.created_by = uid,
    'has_owner', not private.is_guest(r.created_by),
    'invite_policy', r.invite_policy, 'lists_owner_only', r.lists_owner_only);
end;
$$;

-- ---------------------------------------------------------------------
-- Owner settings
-- ---------------------------------------------------------------------

/** Owner only: the room's access rules, including the invite code for the owner's link. */
create or replace function public.room_access(p_room_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
begin
  if not private.is_room_owner(p_room_id) then
    return jsonb_build_object('ok', false, 'error', 'not_owner');
  end if;
  select invite_policy, invite_code, allowed_domains, lists_owner_only, allow_guests into r
  from public.rooms where id = p_room_id;
  return jsonb_build_object('ok', true, 'invite_policy', r.invite_policy,
    'invite_code', r.invite_code, 'allowed_domains', to_jsonb(r.allowed_domains),
    'lists_owner_only', r.lists_owner_only, 'allow_guests', r.allow_guests);
end;
$$;

/**
 * Owner only: change any of the rules (null = leave as is). Domains are cleaned ("@School.org " →
 * "school.org"), de-duplicated, and must look like domains; at most 10.
 */
create or replace function public.set_room_access(
  p_room_id text,
  p_invite_policy text default null,
  p_allowed_domains text[] default null,
  p_lists_owner_only boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cleaned text[];
  bad text;
begin
  if not private.is_room_owner(p_room_id) then
    return jsonb_build_object('ok', false, 'error', 'not_owner');
  end if;
  if p_invite_policy is not null and p_invite_policy not in ('anyone', 'owner', 'closed') then
    return jsonb_build_object('ok', false, 'error', 'bad_policy');
  end if;

  if p_allowed_domains is not null then
    select coalesce(array_agg(distinct d order by d), '{}') into cleaned
    from (
      select lower(regexp_replace(btrim(raw), '^@+', '')) as d
      from unnest(p_allowed_domains) as given(raw)
    ) s
    where d <> '';
    if cardinality(cleaned) > 10 then
      return jsonb_build_object('ok', false, 'error', 'too_many_domains');
    end if;
    select d into bad from unnest(cleaned) as c(d)
    where char_length(d) > 253
       or d !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
    limit 1;
    if bad is not null then
      return jsonb_build_object('ok', false, 'error', 'bad_domain', 'domain', bad);
    end if;
  end if;

  update public.rooms set
    invite_policy = coalesce(p_invite_policy, invite_policy),
    allowed_domains = coalesce(cleaned, allowed_domains),
    lists_owner_only = coalesce(p_lists_owner_only, lists_owner_only)
  where id = p_room_id;

  return public.room_access(p_room_id);
end;
$$;

/** Owner only: a new invite code, so links with the old one stop letting people in. */
create or replace function public.reset_room_invite(p_room_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_room_owner(p_room_id) then
    return jsonb_build_object('ok', false, 'error', 'not_owner');
  end if;
  update public.rooms set invite_code = encode(extensions.gen_random_bytes(12), 'hex')
  where id = p_room_id;
  return public.room_access(p_room_id);
end;
$$;

-- ---------------------------------------------------------------------
-- Lists the owner has locked
-- ---------------------------------------------------------------------

/**
 * With lists_owner_only on, only the owner can add, change or delete lists. Restoring an archived
 * card still brings its archived list back (that's all such an update changes). Database and
 * maintenance work (no signed-in user) and rooms being deleted aren't affected.
 */
create or replace function private.guard_room_lists()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rid text;
  locked boolean;
begin
  if tg_op = 'DELETE' then
    rid := old.room_id;
  else
    rid := new.room_id;
  end if;

  if auth.uid() is not null then
    select r.lists_owner_only into locked from public.rooms r where r.id = rid;
    if coalesce(locked, false) and not private.is_room_owner(rid) and not (
      tg_op = 'UPDATE'
      and old.archived_at is not null and new.archived_at is null
      and new.name is not distinct from old.name
      and new.position is not distinct from old.position
      and new.wip_limit is not distinct from old.wip_limit
      and new.room_id = old.room_id
    ) then
      raise exception 'Only the owner can change the lists in this room.' using errcode = '42501';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke execute on function private.guard_room_lists() from public, anon, authenticated;

drop trigger if exists guard_room_lists on public.categories;
create trigger guard_room_lists before insert or update or delete on public.categories
  for each row execute function private.guard_room_lists();

-- ---------------------------------------------------------------------
-- Stats
-- ---------------------------------------------------------------------

/**
 * Owner only: everything the Stats page charts, in one call.
 *   tasks    every card (not templates): its list, people, due date, whether it's done (by the
 *            room's Crossoffs) and when it was last finished
 *   events   card changes and comments since p_since (all time when null), newest first, at most
 *            3000 of each
 *   people   every account that has been in the room, and the guests in it now
 *   fields   category names and their statuses' labels, to describe changes
 */
create or replace function public.room_stats(p_room_id text, p_since timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  rules jsonb;
  owner_id uuid;
  room_created timestamptz;
begin
  if not private.is_room_owner(p_room_id) then
    return jsonb_build_object('ok', false, 'error', 'not_owner');
  end if;

  select s.crossoffs into rules from public.task_board_settings s where s.room_id = p_room_id;
  rules := coalesce(rules, '[{"field": "status", "value": "completed"}]'::jsonb);
  select created_by, created_at into owner_id, room_created from public.rooms where id = p_room_id;

  return jsonb_build_object(
    'ok', true,
    'room_created_at', room_created,
    'crossoffs', rules,
    'limit', 3000,
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', t.id,
          'title', t.title,
          'list', c.name,
          'list_archived', c.archived_at is not null,
          'created_at', t.created_at,
          'archived_at', t.archived_at,
          'member_ids', to_jsonb(t.member_ids),
          'due_date', t.due_date,
          'done', d.done,
          'done_at', case when d.done then coalesce((
            select max(a.created_at) from public.task_activity a
            where a.task_id = t.id and a.kind = 'field'
              and exists (
                select 1 from jsonb_array_elements(rules) rule
                where rule ->> 'field' = a.detail ->> 'field'
                  and rule ->> 'value' = a.detail ->> 'value')
          ), t.created_at) end)
        order by t.created_at)
      from public.tasks t
      join public.categories c on c.id = t.category_id
      cross join lateral (
        select exists (
          select 1 from jsonb_array_elements(rules) rule
          where (rule ->> 'field' = 'status' and t.status = rule ->> 'value')
             or (rule ->> 'field' = 'urgency' and t.urgency = rule ->> 'value')
             or (rule ->> 'field' not in ('status', 'urgency')
                 and t.custom_fields ->> (rule ->> 'field') = rule ->> 'value')
        ) as done
      ) d
      where t.room_id = p_room_id and not t.is_template
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(e.item order by e.happened desc)
      from (
        (select a.created_at as happened, jsonb_build_object(
            'id', 'a' || a.id, 'task_id', a.task_id, 'actor_id', a.actor_id,
            'actor_name', a.actor_name, 'kind', a.kind, 'detail', a.detail, 'body', '',
            'at', a.created_at) as item
         from public.task_activity a
         where a.room_id = p_room_id and (p_since is null or a.created_at >= p_since)
         order by a.created_at desc
         limit 3000)
        union all
        (select c.created_at, jsonb_build_object(
            'id', 'c' || c.id, 'task_id', c.task_id, 'actor_id', c.author_id,
            'actor_name', c.author_name, 'kind', 'comment', 'detail', '{}'::jsonb,
            'body', left(c.body, 280), 'at', c.created_at)
         from public.task_comments c
         where c.room_id = p_room_id and (p_since is null or c.created_at >= p_since)
         order by c.created_at desc
         limit 3000)
      ) e
    ), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', v.user_id, 'name', p.username, 'avatar_url', p.avatar_url,
          'is_member', m.user_id is not null, 'is_owner', v.user_id = owner_id,
          'is_guest', false, 'last_seen_at', v.last_seen_at)
        order by lower(p.username))
      from private.room_visitors v
      join public.profiles p on p.id = v.user_id
      left join public.room_members m on m.room_id = v.room_id and m.user_id = v.user_id
      where v.room_id = p_room_id
    ), '[]'::jsonb) || coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', m.user_id, 'name', m.display_name, 'avatar_url', null,
          'is_member', true, 'is_owner', false, 'is_guest', true,
          'last_seen_at', m.last_active_at)
        order by m.display_name)
      from public.room_members m
      where m.room_id = p_room_id and m.is_guest
    ), '[]'::jsonb),
    'fields', coalesce((
      select jsonb_agg(f.item)
      from (
        select jsonb_build_object(
            'field', ft.kind,
            'name', coalesce(n.name, case ft.kind when 'status' then 'Progress' else 'Urgency' end),
            'options', coalesce((
              select jsonb_agg(jsonb_build_object('value', o.value, 'label', o.label))
              from public.task_options o where o.room_id = p_room_id and o.type = ft.kind
            ), '[]'::jsonb)) as item
        from unnest(array['status', 'urgency']) as ft(kind)
        left join public.task_field_category_names n
          on n.room_id = p_room_id and n.field_type = ft.kind
        union all
        select jsonb_build_object(
            'field', cf.id::text,
            'name', cf.name,
            'options', coalesce((
              select jsonb_agg(jsonb_build_object('value', o.value, 'label', o.label))
              from public.task_custom_field_options o where o.field_id = cf.id
            ), '[]'::jsonb))
        from public.task_custom_fields cf
        where cf.room_id = p_room_id
      ) f
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.join_room(text, text) from public, anon;
grant execute on function public.join_room(text, text) to authenticated;
revoke execute on function public.enter_room(text) from public, anon;
grant execute on function public.enter_room(text) to authenticated;
revoke execute on function public.room_access(text) from public, anon;
grant execute on function public.room_access(text) to authenticated;
revoke execute on function public.set_room_access(text, text, text[], boolean) from public, anon;
grant execute on function public.set_room_access(text, text, text[], boolean) to authenticated;
revoke execute on function public.reset_room_invite(text) from public, anon;
grant execute on function public.reset_room_invite(text) to authenticated;
revoke execute on function public.room_stats(text, timestamptz) from public, anon;
grant execute on function public.room_stats(text, timestamptz) to authenticated;
