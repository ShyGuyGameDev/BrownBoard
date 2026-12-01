create table if not exists public.room_documents (
  id uuid primary key,
  room_id text not null references public.rooms(id) on delete cascade,
  title text not null check (char_length(title) <= 160),
  tabs jsonb not null check (jsonb_typeof(tabs) = 'array' and jsonb_array_length(tabs) between 1 and 100),
  links jsonb not null default '[]' check (jsonb_typeof(links) = 'array'),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now()
);
create index if not exists room_documents_by_room on public.room_documents(room_id, created_at);
alter table public.room_documents enable row level security;
drop policy if exists room_document_members on public.room_documents;
create policy room_document_members on public.room_documents for all to authenticated
  using ((select private.is_room_member(room_id)))
  with check ((select private.is_room_member(room_id)));
revoke all on public.room_documents from public, anon, authenticated;
grant select, insert on public.room_documents to authenticated;
grant update(title, tabs, links, revision) on public.room_documents to authenticated;
