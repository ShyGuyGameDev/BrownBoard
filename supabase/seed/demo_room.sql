-- =====================================================================
-- Demo room: "Field Guide App", three weeks of a student team's work.
--
-- Paste into the Supabase SQL editor and run it, AFTER every migration (including
-- 20261203_owner_controls_and_stats.sql). Safe to run again: it deletes the demo room and the
-- demo students first, then rebuilds everything with dates relative to today, so the charts
-- always show the last three weeks.
--
-- Owner: shyguygamedev@gmail.com (must have signed in to Chromatic at least once).
-- Room link: <your site>/#/r/chromatic-demo
--
-- The six demo students can sign in with email + password to see the room as a member:
--   maya.chen@students.example.edu    jordan.reyes@students.example.edu
--   priya.patel@students.example.edu  sam.okafor@students.example.edu
--   leo.martins@students.example.edu  ava.kim@students.example.edu (left the room)
--   password for all of them: ChromaticDemo-2026
--
-- What it sets up, to try every feature:
--   lists (one with a WIP limit, one archived), labels (one colour-only), renamed fields
--   ("Priority"), a custom status ("Blocked"), two custom fields with defaults, cards with
--   members, due dates (overdue, today, soon, later, done), checklists, covers, a card template,
--   archived cards, a card a guest made, comments with @mentions, watchers, unread and read
--   notifications, a full activity history for the stats page, two documents linked to cards,
--   and a canvas with notes, shapes, drawing, text, card tiles and a connector.
-- =====================================================================

begin;

-- Our own history, timestamps and notifications are written below, so the triggers that would
-- stamp "now" on them are paused for this transaction (and switched back on at the end).
alter table public.tasks disable trigger log_task_activity;
alter table public.task_comments disable trigger prepare_task_comment;
alter table public.task_comments disable trigger notify_task_comment;

-- ---------------------------------------------------------------------
-- Clear out an earlier run
-- ---------------------------------------------------------------------
delete from public.notifications where room_id = 'chromatic-demo';
delete from public.rooms where id = 'chromatic-demo';
delete from private.deleted_rooms where id = 'chromatic-demo';
delete from auth.users where id in (
  'c4f0de00-0000-4000-8000-000000000001', 'c4f0de00-0000-4000-8000-000000000002',
  'c4f0de00-0000-4000-8000-000000000003', 'c4f0de00-0000-4000-8000-000000000004',
  'c4f0de00-0000-4000-8000-000000000005', 'c4f0de00-0000-4000-8000-000000000006',
  'c4f0de00-0000-4000-8000-000000000007');

-- ---------------------------------------------------------------------
-- Time: "day 0" is 20 days ago, today is day 20. Fractions are school hours in California:
-- .0 = 8am, .5 = 1pm, .9 = 5pm. Nothing lands in the future.
-- ---------------------------------------------------------------------
create or replace function pg_temp.at(d numeric) returns timestamptz language sql stable as $$
  select case when d is not null then least(
    ((date_trunc('day', now() at time zone 'America/Los_Angeles') - interval '20 days'
      + floor(d) * interval '1 day' + (8 + (d - floor(d)) * 10) * interval '1 hour')
     at time zone 'America/Los_Angeles'),
    now() - interval '2 minutes') end
$$;
create or replace function pg_temp.due(rel int) returns date language sql stable as $$
  select (now() at time zone 'America/Los_Angeles')::date + rel
$$;

-- ---------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------
create temp table seed_people (idx int primary key, id uuid, name text, joined numeric, last_seen numeric)
  on commit drop;

do $$
declare
  owner uuid;
begin
  select id into owner from auth.users where lower(email) = 'shyguygamedev@gmail.com';
  if owner is null then
    raise exception 'No account for shyguygamedev@gmail.com yet: sign in to Chromatic once, then run this again.';
  end if;
  insert into seed_people values
    (0, owner, (select username from public.profiles where id = owner), -1, 20),
    (1, 'c4f0de00-0000-4000-8000-000000000001', 'maya_chen',    0.30, 19.8),
    (2, 'c4f0de00-0000-4000-8000-000000000002', 'jordan_reyes', 0.35, 19.6),
    (3, 'c4f0de00-0000-4000-8000-000000000003', 'priya_patel',  0.40, 19.4),
    (4, 'c4f0de00-0000-4000-8000-000000000004', 'sam_okafor',   0.45, 18.7),
    (5, 'c4f0de00-0000-4000-8000-000000000005', 'leo_martins',  1.20, 19.9),
    (6, 'c4f0de00-0000-4000-8000-000000000006', 'ava_kim',      0.50, 6.4),
    (7, 'c4f0de00-0000-4000-8000-000000000007', 'Anonymous Otter', 13.0, 13.2);
end $$;

-- Student accounts (email + password). Creating them makes their profiles.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change, is_anonymous)
select '00000000-0000-0000-0000-000000000000', p.id, 'authenticated', 'authenticated',
       replace(p.name, '_', '.') || '@students.example.edu',
       extensions.crypt('ChromaticDemo-2026', extensions.gen_salt('bf')),
       pg_temp.at(p.joined - 0.05), pg_temp.at(p.last_seen),
       '{"provider":"email","providers":["email"]}'::jsonb,
       jsonb_build_object('preferred_username', p.name),
       pg_temp.at(p.joined - 0.05), pg_temp.at(p.last_seen), '', '', '', '', false
from seed_people p where p.idx between 1 and 6;

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', u.last_sign_in_at, u.created_at, u.updated_at
from auth.users u join seed_people p on p.id = u.id where p.idx between 1 and 6;

-- The guest: a signed-in-anonymously visitor, no profile.
insert into auth.users (instance_id, id, aud, role, raw_app_meta_data, raw_user_meta_data,
                        created_at, updated_at, is_anonymous)
select '00000000-0000-0000-0000-000000000000', p.id, 'authenticated', 'authenticated',
       '{}'::jsonb, '{}'::jsonb, pg_temp.at(p.joined), pg_temp.at(p.last_seen), true
from seed_people p where p.idx = 7;

-- Use whatever usernames the profiles really got (a taken name gets digits added).
update seed_people p set name = pr.username from public.profiles pr where pr.id = p.id and p.idx between 1 and 6;
update public.profiles pr set created_at = pg_temp.at(p.joined - 0.05),
       highlight_color = case p.idx when 1 then '#ec4899' when 5 then '#06b6d4' else null end
from seed_people p where pr.id = p.id and p.idx between 1 and 6;

-- ---------------------------------------------------------------------
-- The room
-- ---------------------------------------------------------------------
insert into public.rooms (id, name, created_by, created_at, last_edited_at,
                          banner_color, banner_pattern, allow_guests)
select 'chromatic-demo', 'Field Guide App', p.id, pg_temp.at(-1), now(),
       '#2f9e6e', 'dots', true
from seed_people p where p.idx = 0;

-- Members (the trigger records each signed-in one as a room visitor). Ava left on day 6, so she
-- is only remembered as a visitor.
insert into public.room_members (room_id, user_id, display_name, is_guest, joined_at, last_active_at)
select 'chromatic-demo', p.id, p.name, p.idx = 7, pg_temp.at(p.joined), pg_temp.at(p.last_seen)
from seed_people p where p.idx <> 6;
insert into private.room_visitors (room_id, user_id, first_seen_at, last_seen_at)
select 'chromatic-demo', p.id, pg_temp.at(p.joined), pg_temp.at(p.last_seen)
from seed_people p where p.idx = 6;

-- ---------------------------------------------------------------------
-- Fields, options and board settings
-- ---------------------------------------------------------------------
-- The built-in statuses and priorities came with the room; add a custom status.
insert into public.task_options (room_id, type, value, label, color, created_at)
values ('chromatic-demo', 'status', 'blocked', 'Blocked', '#ef4444', now() + interval '1 second');

insert into public.task_field_category_names (room_id, field_type, name, default_value, is_deleted) values
  ('chromatic-demo', 'status', 'Progress', 'not_started', false),
  ('chromatic-demo', 'urgency', 'Priority', 'medium', false);

create temp table seed_fields (k text primary key, id uuid default gen_random_uuid()) on commit drop;
insert into seed_fields (k) values ('effort'), ('review');

insert into public.task_custom_fields (id, room_id, name, created_at, default_value)
select id, 'chromatic-demo', case k when 'effort' then 'Effort' else 'Review' end,
       pg_temp.at(case k when 'effort' then 0.2 else 4.0 end),
       case k when 'effort' then 'm' end
from seed_fields;

insert into public.task_custom_field_options (field_id, value, label, color, created_at)
select f.id, o.value, o.label, o.color, pg_temp.at(0.2) + o.ord * interval '1 millisecond'
from seed_fields f
join (values
  ('effort', 1, 's', 'Small', '#22c55e'),
  ('effort', 2, 'm', 'Medium', '#eab308'),
  ('effort', 3, 'l', 'Large', '#f97316'),
  ('review', 1, 'needs_review', 'Needs review', '#a855f7'),
  ('review', 2, 'changes', 'Changes asked', '#f97316'),
  ('review', 3, 'approved', 'Approved', '#10b981')
) as o(field, ord, value, label, color) on o.field = f.k;

insert into public.task_board_settings (room_id, done_field, done_value, crossoffs, color_field)
values ('chromatic-demo', 'status', 'completed', '[{"field":"status","value":"completed"}]', 'urgency');

create temp table seed_labels (k text primary key, id uuid default gen_random_uuid(), name text, color text)
  on commit drop;
insert into seed_labels (k, name, color) values
  ('design', 'Design', '#a855f7'),
  ('frontend', 'Frontend', '#3b82f6'),
  ('backend', 'Backend', '#06b6d4'),
  ('bug', 'Bug', '#ef4444'),
  ('research', 'Research', '#eab308'),
  ('docs', 'Docs', '#64748b'),
  ('pink', '', '#ec4899');
insert into public.task_labels (id, room_id, name, color, created_at)
select id, 'chromatic-demo', name, color, pg_temp.at(0.25) from seed_labels;

-- ---------------------------------------------------------------------
-- Lists
-- ---------------------------------------------------------------------
create temp table seed_lists (name text primary key, id uuid default gen_random_uuid(), pos int,
                              wip int, made numeric, archived numeric) on commit drop;
insert into seed_lists (name, pos, wip, made, archived) values
  ('Backlog', 0, null, 0.1, null),
  ('To do', 1, null, 0.1, null),
  ('In progress', 2, 3, 0.1, null),
  ('Review', 3, null, 0.1, null),
  ('Done', 4, null, 0.1, null),
  ('Sprint 0 ideas', 5, null, 0.15, 4.6);
insert into public.categories (id, room_id, name, position, created_at, archived_at, wip_limit)
select id, 'chromatic-demo', name, pos, pg_temp.at(made), pg_temp.at(archived), wip from seed_lists;

-- ---------------------------------------------------------------------
-- Cards. Each one's path is a list of [day, list] moves after it was made; its Progress follows
-- the list it's in (Done = Completed) unless "status" says otherwise.
-- ---------------------------------------------------------------------
create temp table seed_cards (
  k text primary key, id uuid default gen_random_uuid(),
  title text, descr text, made numeric, by_ int, members int[], labels text[],
  urgency text, effort text, list0 text, path jsonb, status text, review text,
  due int, archived numeric, template boolean default false,
  checklist jsonb, cover text
) on commit drop;

insert into seed_cards (k, title, descr, made, by_, members, labels, urgency, effort, list0, path, status, review, due, archived, template, checklist, cover) values
('c01', 'Set up the repo and automatic checks',
 'GitHub repo, branch rules, and a check that runs the tests on every pull request.',
 0.4, 0, '{2}', '{backend}', 'high', 's', 'To do', '[[0.6,"In progress"],[1.5,"Done"]]', null, null, -18, null, false, null, null),
('c02', 'Pick the app name and logo direction', null,
 0.5, 1, '{1}', '{design}', 'medium', 's', 'To do', '[[1.2,"In progress"],[2.4,"Review"],[3.1,"Done"]]', null, 'approved', -16, null, false, null, '#a855f7'),
('c03', 'Interview 5 students about how they identify plants',
 'Ask what they do now (books? apps? asking a teacher?), what is frustrating, and what they would want on a field trip.',
 0.6, 3, '{3,6}', '{research}', 'high', 'm', 'To do', '[[1.0,"In progress"],[4.5,"Done"]]', null, null, -15, null, false,
 '[{"title":"Interviews","items":[["Maya''s little brother",true],["Two 7th graders",true],["Bio club",true],["Ms. Alvarez''s class",true]]}]', null),
('c04', 'Wireframe the home and search screens', 'Low-fi first. Paper sketches are fine, then Figma.',
 1.2, 1, '{1}', '{design}', 'high', 'm', 'To do', '[[2.0,"In progress"],[4.2,"Review"],[5.3,"Done"]]', null, 'approved', -14, null, false,
 '[{"title":"Screens","items":[["Home",true],["Search results",true],["Species page",true],["Empty states",true]]}]', '#a855f7'),
('c05', 'Choose a plant data source (public API or our own photos)', null,
 1.3, 2, '{2,4}', '{research,backend}', 'critical', 'm', 'To do', '[[1.6,"In progress"],[3.4,"Done"]]', null, null, -16, null, false, null, null),
('c06', 'Database tables for sightings', 'Sighting: who, species, photo, location, time. Keep location rounded so we never store exact home addresses.',
 2.1, 2, '{2}', '{backend}', 'high', 'm', 'Backlog', '[[2.3,"To do"],[3.2,"In progress"],[5.5,"Review"],[6.4,"Done"]]', null, 'approved', -13, null, false, null, null),
('c07', 'Camera capture screen', null,
 3.0, 5, '{5}', '{frontend}', 'high', 'l', 'To do', '[[6.2,"In progress"],[9.4,"Review"],[10.6,"Done"]]', null, 'approved', -9, null, false,
 '[{"title":"Camera","items":[["Ask for permission",true],["Take photo",true],["Retake",true],["Crop to the leaf",true]]}]', null),
('c08', 'Sign in with school Google accounts', null,
 3.2, 2, '{2}', '{backend}', 'critical', 'm', 'To do', '[[7.1,"In progress"],[10.2,"Review"],[11.5,"Done"]]', null, 'approved', -8, null, false, null, null),
('c09', 'Style guide: colours, type and spacing', null,
 3.5, 1, '{1}', '{design,docs}', 'medium', 's', 'To do', '[[4.4,"In progress"],[7.3,"Done"]]', null, null, -12, null, false, null, '#ec4899'),
('c10', 'Search by leaf shape', 'Pick a shape (oval, heart, needle, lobed…) and filter the list.',
 5.2, 4, '{4,5}', '{frontend}', 'medium', 'l', 'Backlog', '[[6.0,"To do"],[9.3,"In progress"],[13.4,"Review"],[14.6,"Done"]]', null, 'approved', -5, null, false, null, null),
('c11', 'Upload photos to storage', null,
 6.1, 2, '{2}', '{backend}', 'high', 'm', 'To do', '[[8.2,"In progress"],[12.3,"Done"]]', null, null, -7, null, false, null, null),
('c12', 'Map of sightings', null,
 7.0, 5, '{5}', '{frontend}', 'medium', 'l', 'Backlog', '[[8.5,"To do"],[11.1,"In progress"],[15.5,"Review"],[16.3,"Done"]]', null, 'approved', -3, null, false, null, '#3b82f6'),
('c13', 'Fix: app crashes when camera permission is denied',
 'Steps: deny camera access, tap the camera button. Expected: a message. Actual: white screen.',
 10.8, 4, '{5}', '{bug}', 'critical', 's', 'To do', '[[10.9,"In progress"],[11.2,"Done"]]', null, null, null, null, false, null, null),
('c14', 'Write the onboarding copy', null,
 8.3, 3, '{3}', '{docs}', 'low', 's', 'To do', '[[12.4,"In progress"],[15.1,"Done"]]', null, null, -4, null, false, null, null),
('c15', 'Accessibility pass (contrast, screen reader labels)', 'Check every screen with VoiceOver and the contrast checker.',
 9.1, 0, '{1,3}', '{design,pink}', 'high', 'm', 'Backlog', '[[10.0,"To do"],[14.3,"In progress"],[18.2,"Review"]]', null, 'needs_review', 1, null, false,
 '[{"title":"Screens","items":[["Home",true],["Search",true],["Camera",true],["Species page",false],["Map",false]]},{"title":"Tools","items":[["VoiceOver",true],["Contrast checker",true]]}]', null),
('c16', 'Species detail page', 'Photo carousel, name, fun fact, where it''s been seen nearby.',
 9.4, 1, '{1,5}', '{frontend}', 'high', 'l', 'To do', '[[13.2,"In progress"]]', null, null, 0, null, false,
 '[{"title":"Sections","items":[["Photos",true],["Name + Latin name",true],["Fun fact",false],["Nearby sightings",false]]}]', '#22c55e'),
('c17', 'Offline mode for field trips', 'Save sightings on the phone when there''s no signal and upload them later.',
 10.2, 2, '{2,4}', '{backend}', 'critical', 'l', 'Backlog', '[[11.0,"To do"],[15.4,"In progress"]]', 'blocked', null, -2, null, false, null, null),
('c18', 'Teacher dashboard export (CSV)', null,
 11.3, 0, '{4}', '{backend}', 'medium', 'm', 'To do', '[[17.1,"In progress"]]', null, null, 3, null, false, null, null),
('c19', 'Fix: duplicate sightings after a slow upload', 'Happens on school wifi. The retry sends the same sighting twice.',
 14.2, 5, '{2}', '{bug}', 'high', 's', 'To do', '[[14.5,"In progress"],[16.4,"Review"],[17.6,"In progress"],[19.3,"Review"]]', null, 'needs_review', -1, null, false, null, null),
('c20', 'Usability test with 6th graders', null,
 12.2, 3, '{3,1}', '{research}', 'medium', 'm', 'To do', '[]', null, null, 6, null, false,
 '[{"title":"Prep","items":[["Permission from Ms. Alvarez",true],["Task list for testers",false],["Notes sheet",false]]}]', null),
('c21', 'App store screenshots', null,
 13.4, 1, '{1}', '{design}', 'low', 's', 'To do', '[]', null, null, 10, null, false, null, null),
('c22', 'Leaderboard for most species found', null,
 15.1, 4, '{}', '{frontend}', 'low', 'm', 'Backlog', '[]', null, null, null, null, false, null, null),
('c23', 'Dark mode', null,
 16.2, 5, '{}', '{frontend,design}', 'low', 'm', 'Backlog', '[]', null, null, null, null, false, null, null),
('c24', 'Push notifications for nearby sightings', 'Maybe after the showcase.',
 16.5, 4, '{}', '{backend}', 'tabled', 'l', 'Backlog', '[]', null, null, null, null, false, null, null),
('c25', 'Spanish translation', null,
 17.2, 3, '{3}', '{docs}', 'medium', 'm', 'To do', '[]', null, null, 8, null, false, null, null),
('c26', 'Fix: map pins overlap when zoomed out', null,
 18.1, 2, '{5}', '{bug}', 'medium', 's', 'To do', '[[19.5,"In progress"]]', null, null, 2, null, false, null, null),
('c27', 'Showcase presentation slides', null,
 18.4, 3, '{0,3}', '{docs}', 'high', 'm', 'To do', '[]', null, null, 12, null, false,
 '[{"title":"Slides","items":[["Problem",false],["Demo",false],["What we learned",false],["Next steps",false]]}]', '#eab308'),
('c28', 'Rate-limit photo uploads', null,
 19.2, 2, '{2}', '{backend}', 'medium', 's', 'Backlog', '[]', null, null, null, null, false, null, null),
('c29', 'Bird calls (stretch goal)', null,
 2.4, 6, '{}', '{research}', 'tabled', 'l', 'Sprint 0 ideas', '[]', null, null, null, null, false, null, null),
('c30', 'AR overlay that labels plants through the camera', null,
 2.6, 4, '{}', '{research}', 'tabled', 'l', 'Sprint 0 ideas', '[]', null, null, null, null, false, null, null),
('c31', 'Old logo concepts', null,
 1.0, 1, '{1}', '{design}', 'low', 's', 'To do', '[[1.1,"In progress"],[3.0,"Done"]]', null, null, null, 8.0, false, null, null),
('c32', 'Bug report', E'What happened:\n\nWhat you expected:\n\nPhone and app version:',
 1.1, 0, '{}', '{bug}', 'high', 's', 'Backlog', '[]', null, null, null, null, true,
 '[{"title":"Before you file","items":[["Steps to reproduce",false],["Screenshot",false],["Checked it isn''t already reported",false]]}]', null),
('c33', 'Idea: QR codes on the trail signs that open the species page', null,
 13.1, 7, '{}', '{}', 'low', 'm', 'Backlog', '[]', null, null, null, null, false, null, null),
('c34', 'Duplicate sightings bug (same as the other card)', null,
 16.6, 5, '{}', '{bug}', 'medium', 's', 'To do', '[]', null, null, null, 16.7, false, null, null);

-- Where each card ends up, and its Progress.
create temp table seed_moves on commit drop as
select c.k, (m.value ->> 0)::numeric as day, m.value ->> 1 as list, m.ordinality as n
from seed_cards c, jsonb_array_elements(c.path) with ordinality m;

alter table seed_cards add column final_list text, add column done_at numeric;
update seed_cards c set
  final_list = coalesce((select m.list from seed_moves m where m.k = c.k order by n desc limit 1), c.list0),
  done_at = (select m.day from seed_moves m where m.k = c.k and m.list = 'Done' order by n desc limit 1);

create or replace function pg_temp.status_for(list text) returns text language sql immutable as $$
  select case list when 'Done' then 'completed' when 'In progress' then 'in_progress'
                   when 'Review' then 'in_progress' else 'not_started' end
$$;

insert into public.tasks (id, room_id, category_id, title, description, status, urgency, position,
                          created_at, due_date, custom_fields, label_ids, checklists, cover,
                          member_ids, archived_at, is_template)
select c.id, 'chromatic-demo', l.id, c.title, c.descr,
       coalesce(c.status, pg_temp.status_for(c.final_list)), c.urgency,
       row_number() over (partition by c.final_list order by c.made) - 1,
       pg_temp.at(c.made), pg_temp.due(c.due),
       jsonb_strip_nulls(jsonb_build_object(
         (select id::text from seed_fields where k = 'effort'), c.effort,
         (select id::text from seed_fields where k = 'review'), c.review)),
       coalesce((select array_agg(s.id) from seed_labels s where s.k = any(c.labels)), '{}'),
       coalesce((
         select jsonb_agg(jsonb_build_object(
           'id', gen_random_uuid(), 'title', cl.value ->> 'title',
           'items', (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'text', i.value ->> 0,
                                                         'done', (i.value -> 1)::boolean) order by i.ordinality)
                     from jsonb_array_elements(cl.value -> 'items') with ordinality i)) order by cl.ordinality)
         from jsonb_array_elements(c.checklist) with ordinality cl), '[]'),
       case when c.cover is not null then jsonb_build_object('color', c.cover) end,
       coalesce((select array_agg(p.id order by array_position(c.members, p.idx)) from seed_people p where p.idx = any(c.members)), '{}'),
       pg_temp.at(c.archived), c.template
from seed_cards c join seed_lists l on l.name = c.final_list;

-- ---------------------------------------------------------------------
-- Activity history (what the card's "Activity" and the stats page read)
-- ---------------------------------------------------------------------
create temp table seed_activity (day numeric, k text, by_ int, kind text, detail jsonb) on commit drop;

-- Made.
insert into seed_activity select c.made, c.k, c.by_, 'created', jsonb_build_object('list', c.list0) from seed_cards c;

-- Moves, done by the first person on the card (or whoever made it), with the Progress change.
insert into seed_activity
select m.day, m.k, coalesce(c.members[1], c.by_), 'moved',
       jsonb_build_object('from', coalesce(lag(m.list) over (partition by m.k order by m.n), c.list0), 'to', m.list)
from seed_moves m join seed_cards c using (k);
insert into seed_activity
select day, k, by_, 'field', jsonb_build_object('field', 'status', 'value', status)
from (
  select m.day, m.k, coalesce(c.members[1], c.by_) as by_, pg_temp.status_for(m.list) as status,
         coalesce(lag(pg_temp.status_for(m.list)) over (partition by m.k order by m.n), pg_temp.status_for(c.list0)) as before
  from seed_moves m join seed_cards c using (k)
) s where status <> before;
-- Offline mode got stuck.
insert into seed_activity values (17.3, 'c17', 2, 'field', '{"field":"status","value":"blocked"}');

-- People put on cards (an hour after it was made), by whoever made it.
insert into seed_activity
select c.made + 0.1, c.k, c.by_, 'members',
       jsonb_build_object('added', (select jsonb_agg(p.name order by array_position(c.members, p.idx))
                                    from seed_people p where p.idx = any(c.members)), 'removed', '[]'::jsonb)
from seed_cards c where cardinality(c.members) > 0 and not c.template;

-- Due dates set.
insert into seed_activity
select c.made + 0.12, c.k, c.by_, 'due', jsonb_build_object('due', pg_temp.due(c.due))
from seed_cards c where c.due is not null;
-- The usability test date moved once.
insert into seed_activity values (16.2, 'c20', 3, 'due', jsonb_build_object('due', pg_temp.due(6)));

-- Review field changes, and a priority bump.
insert into seed_activity
select coalesce((select max(m.day) from seed_moves m where m.k = c.k and m.list = 'Review'), c.made) + 0.05,
       c.k, coalesce(c.members[1], c.by_), 'field',
       jsonb_build_object('field', (select id::text from seed_fields where k = 'review'), 'value', 'needs_review')
from seed_cards c where c.review is not null;
insert into seed_activity
select c.done_at - 0.05, c.k, 0, 'field',
       jsonb_build_object('field', (select id::text from seed_fields where k = 'review'), 'value', 'approved')
from seed_cards c where c.review = 'approved';
insert into seed_activity values
  (17.55, 'c19', 0, 'field', jsonb_build_object('field', (select id::text from seed_fields where k = 'review'), 'value', 'changes')),
  (16.45, 'c19', 5, 'field', jsonb_build_object('field', (select id::text from seed_fields where k = 'review'), 'value', 'needs_review')),
  (15.0, 'c17', 0, 'field', '{"field":"urgency","value":"critical"}');

-- Archiving.
insert into seed_activity select c.archived, c.k, c.by_, 'archived', '{}'::jsonb from seed_cards c where c.archived is not null;

insert into public.task_activity (room_id, task_id, actor_id, actor_name, kind, detail, created_at)
select 'chromatic-demo', c.id, p.id, p.name, a.kind, a.detail, pg_temp.at(a.day)
from seed_activity a join seed_cards c using (k) join seed_people p on p.idx = a.by_
order by a.day;

-- ---------------------------------------------------------------------
-- Comments. {n} becomes an @mention of person n.
-- ---------------------------------------------------------------------
create temp table seed_comments (day numeric, k text, by_ int, body text, edited numeric) on commit drop;
insert into seed_comments values
  (0.7,  'c01', 2, 'Repo is up. Everyone should have an invite in their school email.', null),
  (1.4,  'c01', 0, 'Nice. {2} can you add a short README on how to run it?', null),
  (1.6,  'c05', 4, 'The public API has 400k species but the photos are huge. We could cache thumbnails.', null),
  (2.3,  'c05', 2, 'Going with the API plus our own photos for the 50 plants around campus.', null),
  (2.5,  'c02', 1, 'Shortlist: Leaflet, Sprout Spotter, Field Guide. Vote by Friday!', null),
  (2.9,  'c02', 3, 'Field Guide is the clearest. Leaflet is already a map library name.', null),
  (3.1,  'c03', 3, 'Big takeaway: nobody wants to type. Camera first, search second.', null),
  (3.6,  'c03', 6, 'Notes from my two interviews are in the Project plan doc.', null),
  (4.3,  'c04', 0, 'These look great {1}. Could search be one tap from the home screen?', null),
  (4.4,  'c04', 1, 'Yes, moved it to the top bar.', 4.45),
  (5.6,  'c06', 0, 'Rounding location to ~100m is a good call.', null),
  (6.5,  'c07', 5, 'Started on the camera screen. Using the front camera by default was a mistake, fixed.', null),
  (9.5,  'c07', 1, 'Tested on my phone, works. The shutter button is a bit small.', null),
  (10.3, 'c08', 2, 'Google sign-in works with school accounts. {0} can you check it on yours?', null),
  (10.5, 'c08', 0, 'Works for me 👍', null),
  (10.85,'c13', 4, 'Found this during class demo. Repro is in the description.', null),
  (11.2, 'c13', 5, 'Fixed, it shows a message with a button to open Settings now.', null),
  (12.5, 'c11', 2, 'Photos upload in the background now, max 2 MB after resizing.', null),
  (13.2, 'c33', 7, 'Our trail has signs already, QR codes would be easy to add.', null),
  (13.6, 'c10', 0, '{4} {5} this is due Monday, how is it looking?', null),
  (13.7, 'c10', 4, 'Filters work, just polishing the icons.', null),
  (14.6, 'c19', 5, 'Reproduced it on the library wifi. Working on it.', null),
  (15.2, 'c17', 4, 'Storing sightings in the phone is easy, syncing them later is the hard part.', null),
  (15.6, 'c12', 1, 'Pins could use our green instead of the default red.', null),
  (16.4, 'c19', 0, 'Fix looks right but it still doubles when you tap Save twice fast.', null),
  (17.3, 'c17', 2, 'Blocked: we need to decide what happens when two people edit the same sighting offline. {0} can we talk Monday?', null),
  (17.4, 'c17', 0, 'Yes. Simplest rule: last save wins, and we keep both photos.', null),
  (17.7, 'c15', 3, 'Contrast fails on the light green buttons. {1} can we darken them?', null),
  (18.0, 'c15', 1, 'Darkened them in the style guide, updating screens now.', null),
  (18.3, 'c16', 5, 'Carousel is done. Starting on nearby sightings.', null),
  (18.6, 'c27', 3, '{0} added you so you can see the outline. Draft by next Wednesday.', null),
  (19.1, 'c18', 4, 'Export works but the dates come out in UTC. Fixing.', null),
  (19.4, 'c19', 5, 'Save button now disables while saving. {0} ready for another look.', null),
  (19.6, 'c26', 2, 'Grouping nearby pins into a bubble with a number.', null),
  (19.8, 'c16', 1, 'Fun fact text is in the doc, {5} you can copy it from there.', null);

-- "{3}" becomes "@priya_patel" (or whatever name that person has).
create or replace function pg_temp.fill(body text) returns text language plpgsql stable as $$
declare p record;
begin
  for p in select idx, name from seed_people loop
    body := replace(body, '{' || p.idx || '}', '@' || p.name);
  end loop;
  return body;
end $$;

insert into public.task_comments (room_id, task_id, author_id, author_name, body, mentions, created_at, edited_at)
select 'chromatic-demo', c.id, a.id, a.name, pg_temp.fill(s.body),
       coalesce((select array_agg(p.id) from seed_people p where s.body like '%{' || p.idx || '}%'), '{}'),
       pg_temp.at(s.day), pg_temp.at(s.edited)
from seed_comments s join seed_cards c using (k) join seed_people a on a.idx = s.by_;

-- ---------------------------------------------------------------------
-- Watching and the owner's bell
-- ---------------------------------------------------------------------
insert into public.task_watchers (task_id, user_id, room_id, created_at)
select c.id, p.id, 'chromatic-demo', pg_temp.at(w.day)
from (values ('c15', 0, 9.2), ('c17', 0, 10.3), ('c19', 0, 14.3), ('c16', 1, 9.5), ('c17', 4, 15.2)) as w(k, who, day)
join seed_cards c on c.k = w.k join seed_people p on p.idx = w.who;

insert into public.notifications (user_id, room_id, task_id, kind, actor_name, task_title, body, detail, created_at, read_at)
select o.id, 'chromatic-demo', c.id, n.kind, a.name, c.title, coalesce(pg_temp.fill(n.body), ''), n.detail, pg_temp.at(n.day), pg_temp.at(n.read)
from (values
  (10.3, 'c08', 2, 'mention', 'Google sign-in works with school accounts. {0} can you check it on yours?', null::jsonb, 10.4),
  (13.7, 'c10', 4, 'comment', 'Filters work, just polishing the icons.', null, 13.9),
  (17.3, 'c17', 2, 'mention', 'Blocked: we need to decide what happens when two people edit the same sighting offline. {0} can we talk Monday?', null, 17.35),
  (17.7, 'c15', 3, 'comment', 'Contrast fails on the light green buttons. {1} can we darken them?', null, null),
  (18.2, 'c15', 1, 'activity', null, '{"changes":[{"kind":"moved","detail":{"from":"In progress","to":"Review"}}]}', null),
  (18.6, 'c27', 3, 'added', null, null, null),
  (18.6, 'c27', 3, 'mention', '{0} added you so you can see the outline. Draft by next Wednesday.', null, null),
  (19.3, 'c19', 5, 'activity', null, '{"changes":[{"kind":"moved","detail":{"from":"In progress","to":"Review"}}]}', null),
  (19.4, 'c19', 5, 'mention', 'Save button now disables while saving. {0} ready for another look.', null, null)
) as n(day, k, by_, kind, body, detail, read)
join seed_cards c on c.k = n.k join seed_people a on a.idx = n.by_
cross join (select id, name from seed_people where idx = 0) o;

-- ---------------------------------------------------------------------
-- Documents
-- ---------------------------------------------------------------------
insert into public.room_documents (id, room_id, title, tabs, links, revision, created_at)
select gen_random_uuid(), 'chromatic-demo', 'Project plan',
  jsonb_build_array(
    jsonb_build_object('id', gen_random_uuid(), 'title', 'Overview', 'html',
      '<h1>Field Guide</h1><p>An app that helps students identify plants on campus and on field trips, and keeps a shared map of what the class has found.</p>'
      || '<h2>Goals</h2><ul><li>Identify a plant from a photo in under 30 seconds</li><li>Works on a field trip with no signal</li><li>Teachers can export what their class found</li></ul>'
      || '<h2>Timeline</h2><table><tbody><tr><th>Week</th><th>Focus</th></tr><tr><td>1</td><td>Research and design</td></tr><tr><td>2</td><td>Camera, sign-in, storage</td></tr><tr><td>3</td><td>Search, map, polish</td></tr><tr><td>4</td><td>Testing and showcase</td></tr></tbody></table>'),
    jsonb_build_object('id', gen_random_uuid(), 'title', 'Interview notes', 'html',
      '<h2>Student interviews</h2><ol><li><b>7th grader:</b> uses a paper guide, gives up when leaves don''t match the drawings.</li><li><b>Bio club:</b> wants to log what they find and see it on a map.</li><li><b>Teacher:</b> needs to see who found what for grading.</li></ol><blockquote>"I don''t want to type anything when I''m outside."</blockquote>'),
    jsonb_build_object('id', gen_random_uuid(), 'title', 'Meeting notes', 'html',
      '<h2>Week 3 stand-up</h2><ul><li>Offline mode is blocked on the sync rule. Decision: last save wins, keep both photos.</li><li>Duplicate sightings fix is in review.</li><li>Usability test moved to next week.</li></ul><p><i>Next meeting: Monday, lunch.</i></p>')),
  jsonb_build_array(
    jsonb_build_object('kind', 'task', 'id', (select id::text from seed_cards where k = 'c17'), 'label', (select title from seed_cards where k = 'c17')),
    jsonb_build_object('kind', 'task', 'id', (select id::text from seed_cards where k = 'c20'), 'label', (select title from seed_cards where k = 'c20'))),
  7, pg_temp.at(0.8);

insert into public.room_documents (id, room_id, title, tabs, links, revision, created_at)
select gen_random_uuid(), 'chromatic-demo', 'Showcase script',
  jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'title', 'Script', 'html',
    '<h2>Showcase (3 minutes)</h2><ol><li><b>Priya:</b> the problem, with a quote from the interviews</li><li><b>Leo:</b> live demo: photo of the oak by the gym</li><li><b>Maya:</b> design choices and accessibility</li><li><b>Jordan:</b> how offline mode works</li></ol><p>Backup plan if the wifi is down: screen recording on the laptop.</p>')),
  jsonb_build_array(jsonb_build_object('kind', 'task', 'id', (select id::text from seed_cards where k = 'c27'), 'label', (select title from seed_cards where k = 'c27'))),
  2, pg_temp.at(18.5);

-- ---------------------------------------------------------------------
-- Canvas
-- ---------------------------------------------------------------------
insert into public.strokes (room_id, data, created_at)
select 'chromatic-demo', e.data, pg_temp.at(e.day) + e.n * interval '1 millisecond'
from (values
  (1, 3.7, jsonb_build_object('id', 'demo-title', 'type', 'text', 'userId', (select id from seed_people where idx = 0),
     'points', '[{"x":80,"y":40},{"x":620,"y":90}]'::jsonb, 'text', 'Field Guide: how a sighting works', 'fontSize', 32, 'color', 'auto')),
  (2, 3.7, jsonb_build_object('id', 'demo-note-1', 'type', 'text', 'note', '#fde68a', 'userId', (select id from seed_people where idx = 3),
     'points', '[{"x":80,"y":140},{"x":300,"y":300}]'::jsonb, 'text', '1. Take a photo of a leaf', 'fontSize', 18, 'color', 'auto')),
  (3, 3.8, jsonb_build_object('id', 'demo-note-2', 'type', 'text', 'note', '#bbf7d0', 'userId', (select id from seed_people where idx = 3),
     'points', '[{"x":360,"y":140},{"x":580,"y":300}]'::jsonb, 'text', '2. App suggests 3 matches', 'fontSize', 18, 'color', 'auto')),
  (4, 3.8, jsonb_build_object('id', 'demo-note-3', 'type', 'text', 'note', '#bfdbfe', 'userId', (select id from seed_people where idx = 1),
     'points', '[{"x":640,"y":140},{"x":860,"y":300}]'::jsonb, 'text', '3. Pick one, it''s saved on the class map', 'fontSize', 18, 'color', 'auto')),
  (5, 3.9, jsonb_build_object('id', 'demo-arrow-1', 'type', 'connector', 'from', 'demo-note-1', 'to', 'demo-note-2', 'points', '[]'::jsonb, 'color', 'auto', 'lineWidth', 3)),
  (6, 3.9, jsonb_build_object('id', 'demo-arrow-2', 'type', 'connector', 'from', 'demo-note-2', 'to', 'demo-note-3', 'points', '[]'::jsonb, 'color', 'auto', 'lineWidth', 3)),
  (7, 5.4, jsonb_build_object('id', 'demo-circle', 'type', 'shape', 'shapeKind', 'circle', 'fill', 'outline', 'color', '#ef4444', 'lineWidth', 4,
     'userId', (select id from seed_people where idx = 0), 'points', '[{"x":620,"y":110},{"x":880,"y":330}]'::jsonb)),
  (8, 5.4, jsonb_build_object('id', 'demo-scribble', 'type', 'stroke', 'color', '#ef4444', 'lineWidth', 4, 'userId', (select id from seed_people where idx = 0),
     'points', '[{"x":900,"y":180},{"x":930,"y":160},{"x":960,"y":150},{"x":990,"y":155},{"x":1010,"y":175},{"x":1000,"y":200},{"x":975,"y":215}]'::jsonb)),
  (9, 5.5, jsonb_build_object('id', 'demo-text-2', 'type', 'text', 'userId', (select id from seed_people where idx = 0),
     'points', '[{"x":900,"y":230},{"x":1160,"y":270}]'::jsonb, 'text', 'Needs to work offline!', 'fontSize', 20, 'color', '#ef4444')),
  (10, 12.0, jsonb_build_object('id', 'demo-card-16', 'type', 'task', 'taskId', (select id from seed_cards where k = 'c16'), 'userId', (select id from seed_people where idx = 1),
     'points', '[{"x":80,"y":420},{"x":340,"y":560}]'::jsonb)),
  (11, 12.0, jsonb_build_object('id', 'demo-card-17', 'type', 'task', 'taskId', (select id from seed_cards where k = 'c17'), 'userId', (select id from seed_people where idx = 2),
     'points', '[{"x":640,"y":420},{"x":900,"y":560}]'::jsonb)),
  (12, 12.1, jsonb_build_object('id', 'demo-arrow-3', 'type', 'connector', 'from', 'demo-note-3', 'to', 'demo-card-17', 'points', '[]'::jsonb, 'color', 'auto', 'lineWidth', 3)),
  (13, 12.2, jsonb_build_object('id', 'demo-note-4', 'type', 'text', 'note', '#fbcfe8', 'userId', (select id from seed_people where idx = 2),
     'tag', (select id from seed_cards where k = 'c17'),
     'points', '[{"x":940,"y":420},{"x":1160,"y":560}]'::jsonb, 'text', 'Sync rule: last save wins, keep both photos', 'fontSize', 16, 'color', 'auto')),
  (14, 12.3, jsonb_build_object('id', 'demo-star', 'type', 'shape', 'shapeKind', 'star', 'fill', 'fill', 'color', '#eab308', 'lineWidth', 3,
     'userId', (select id from seed_people where idx = 5), 'points', '[{"x":360,"y":440},{"x":420,"y":500}]'::jsonb))
) as e(n, day, data);

-- ---------------------------------------------------------------------
-- Done: switch the paused triggers back on.
-- ---------------------------------------------------------------------
alter table public.tasks enable trigger log_task_activity;
alter table public.task_comments enable trigger prepare_task_comment;
alter table public.task_comments enable trigger notify_task_comment;

commit;

select 'Demo room ready: open #/r/chromatic-demo' as result,
       (select count(*) from public.tasks where room_id = 'chromatic-demo') as cards,
       (select count(*) from public.task_activity where room_id = 'chromatic-demo') as changes,
       (select count(*) from public.task_comments where room_id = 'chromatic-demo') as comments;
