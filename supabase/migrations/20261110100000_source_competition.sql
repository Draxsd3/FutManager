alter table public.editor_clubs add column if not exists source_competition_id text;
alter table public.editor_clubs add column if not exists source_competition_tier integer;
