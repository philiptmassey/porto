-- Run against a local Supabase database after applying the migrations.
-- Exercises both users through the authenticated role; all changes roll back.
begin;

create temporary table porto_rls_context (
  user_a uuid not null,
  user_b uuid not null,
  source_a uuid not null,
  source_b uuid not null,
  item_a uuid not null,
  item_b uuid not null
);

do $$
declare
  user_a uuid := gen_random_uuid();
  user_b uuid := gen_random_uuid();
  source_a uuid := gen_random_uuid();
  source_b uuid := gen_random_uuid();
  item_a uuid := gen_random_uuid();
  item_b uuid := gen_random_uuid();
begin
  insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at)
  values
    (user_a, 'authenticated', 'authenticated', user_a::text || '@porto-rls.invalid', '', now()),
    (user_b, 'authenticated', 'authenticated', user_b::text || '@porto-rls.invalid', '', now());

  insert into public.sources (id, user_id, url, title)
  values
    (source_a, user_a, 'https://a.example/feed.xml', 'A feed'),
    (source_b, user_b, 'https://b.example/feed.xml', 'B feed');
  insert into public.item_state (id, user_id, source_id, item_key, title, url)
  values
    (item_a, user_a, source_a, 'a-item', 'A item', 'https://a.example/1'),
    (item_b, user_b, source_b, 'b-item', 'B item', 'https://b.example/1');
  insert into pg_temp.porto_rls_context values (user_a, user_b, source_a, source_b, item_a, item_b);
end;
$$;

grant select on pg_temp.porto_rls_context to authenticated;
select set_config('request.jwt.claim.sub', (select user_a::text from pg_temp.porto_rls_context), true);
set local role authenticated;

do $$
declare
  own_sources integer;
  own_items integer;
  changed integer;
  other_delete_count integer;
  own_item_id uuid := (select item_a from pg_temp.porto_rls_context);
  own_source_id uuid := (select source_a from pg_temp.porto_rls_context);
  other_item_id uuid := (select item_b from pg_temp.porto_rls_context);
  open_event_id uuid := gen_random_uuid();
begin
  select count(*) into own_sources from public.sources;
  select count(*) into own_items from public.item_state;
  if own_sources <> 1 or own_items <> 1 then
    raise exception 'user A can read other users source or item rows';
  end if;

  select public.mark_items_seen(array[
    (select item_a from pg_temp.porto_rls_context),
    (select item_b from pg_temp.porto_rls_context)
  ]) into changed;
  if changed <> 1 then raise exception 'seen RPC did not restrict updates to user A'; end if;
  select public.mark_items_seen(array[(select item_a from pg_temp.porto_rls_context)]) into changed;
  if changed <> 0 then raise exception 'seen RPC was not idempotent'; end if;
  select public.undo_items_seen(array[
    (select item_a from pg_temp.porto_rls_context),
    (select item_b from pg_temp.porto_rls_context)
  ]) into changed;
  if changed <> 1 then raise exception 'undo RPC did not restore only user A item'; end if;

  if exists (select 1 from public.story_opens) then
    raise exception 'plain seen and undo RPCs created open events';
  end if;
  if public.open_inbox_item(other_item_id, open_event_id, 1, false) <> 0 then
    raise exception 'user A marked user B item as open';
  end if;
  if public.open_inbox_item(own_item_id, open_event_id, 3, true) <> 1 then
    raise exception 'opening an unread item did not mark it seen';
  end if;
  if not exists (
    select 1 from public.story_opens
    where event_id = open_event_id and item_id = own_item_id and source_id = own_source_id
      and headline = 'A item' and inbox_position = 3 and excerpts_shown and opened_at = now()
  ) then
    raise exception 'open event did not record the story and inbox context';
  end if;
  if public.undo_items_seen(array[own_item_id]) <> 1 then
    raise exception 'opening a story could not be undone';
  end if;
  if public.open_inbox_item(own_item_id, open_event_id, 3, true) <> 0
    or exists (select 1 from public.item_state where id = own_item_id and seen_at is not null)
    or (select count(*) from public.story_opens) <> 1 then
    raise exception 'retry rewrote the restored seen state or duplicated the event';
  end if;
  if public.open_inbox_item(own_item_id, gen_random_uuid(), 1, false) <> 1 then
    raise exception 'reopening a restored story did not mark it seen';
  end if;
  if (select count(*) from public.story_opens) <> 2 then
    raise exception 'reopening a restored story did not add an event';
  end if;

  delete from public.sources
  where id = (select source_b from pg_temp.porto_rls_context);
  get diagnostics other_delete_count = row_count;
  if other_delete_count <> 0 then raise exception 'user A deleted another user source'; end if;

  begin
    update public.item_state
    set user_id = (select user_b from pg_temp.porto_rls_context)
    where id = (select item_a from pg_temp.porto_rls_context);
    raise exception 'user A changed item ownership';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

reset role;
select set_config('request.jwt.claim.sub', (select user_b::text from pg_temp.porto_rls_context), true);
set local role authenticated;

do $$
declare
  own_sources integer;
  own_items integer;
begin
  select count(*) into own_sources from public.sources;
  select count(*) into own_items from public.item_state;
  if own_sources <> 1 or own_items <> 1 then
    raise exception 'user B can read other users source or item rows';
  end if;
  if exists (select 1 from public.story_opens) then
    raise exception 'user B can read user A open events';
  end if;
end;
$$;

reset role;

delete from public.sources where id = (select source_a from pg_temp.porto_rls_context);
do $$
begin
  if (select count(*) from public.story_opens where source_id = (select source_a from pg_temp.porto_rls_context)) <> 2 then
    raise exception 'deleting a feed removed historical open events';
  end if;
  if has_function_privilege('anon', 'public.open_inbox_item(uuid,uuid,integer,boolean)', 'execute')
    or has_table_privilege('anon', 'public.story_opens', 'select') then
    raise exception 'anonymous users can access story opens';
  end if;
end;
$$;

rollback;
