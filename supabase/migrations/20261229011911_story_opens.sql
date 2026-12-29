create table public.story_opens (
  user_id uuid not null references auth.users (id) on delete cascade,
  event_id uuid not null,
  -- Keep the event when feed refresh prunes the story or a feed is removed.
  item_id uuid not null,
  source_id uuid not null,
  headline text check (char_length(headline) <= 256),
  opened_at timestamptz not null default now(),
  inbox_position integer not null check (inbox_position > 0),
  excerpts_shown boolean not null,
  primary key (user_id, event_id)
);

alter table public.story_opens enable row level security;

revoke all on public.story_opens from public, anon, authenticated;
grant select on public.story_opens to authenticated;
grant insert (user_id, event_id, item_id, source_id, headline, inbox_position, excerpts_shown)
  on public.story_opens to authenticated;

create policy story_opens_select_own on public.story_opens
  for select to authenticated using ((select auth.uid()) = user_id);

create policy story_opens_insert_own on public.story_opens
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.item_state i
      where i.id = story_opens.item_id
        and i.user_id = story_opens.user_id
        and i.source_id = story_opens.source_id
        and i.url is not null
    )
  );

create function public.open_inbox_item(
  p_item_id uuid,
  p_event_id uuid,
  p_inbox_position integer,
  p_excerpts_shown boolean
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.story_opens (user_id, event_id, item_id, source_id, headline, inbox_position, excerpts_shown)
  select i.user_id, p_event_id, i.id, i.source_id, left(i.title, 256), p_inbox_position, p_excerpts_shown
  from public.item_state i
  where i.id = p_item_id and i.user_id = (select auth.uid()) and i.url is not null
  on conflict (user_id, event_id) do nothing;

  -- A retried open must not mark the story seen again after an undo.
  if not found then
    return 0;
  end if;

  return public.mark_items_seen(array[p_item_id]);
end;
$$;

revoke all on function public.open_inbox_item(uuid, uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.open_inbox_item(uuid, uuid, integer, boolean) to authenticated;
