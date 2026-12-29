-- 畫紅包PK投票評分 — Supabase 資料表與權限設定
-- 使用方法：Supabase Dashboard → SQL Editor → New query → 貼上整份 → Run
-- 只需要執行一次。截止時間：2027/1/11 上午10:00 (Asia/Taipei) = 2027-01-11 02:00 UTC

create table if not exists public.artworks (
  id uuid primary key default gen_random_uuid(),
  nickname text not null check (char_length(nickname) between 1 and 30),
  team text not null check (team in ('north', 'south')),
  title text check (char_length(title) <= 60),
  image_data text not null check (char_length(image_data) < 1200000),
  device_id text not null check (char_length(device_id) between 8 and 64),
  created_at timestamptz not null default now()
);

create table if not exists public.scores (
  id uuid primary key default gen_random_uuid(),
  artwork_id uuid not null references public.artworks(id) on delete cascade,
  scorer_nickname text not null check (char_length(scorer_nickname) between 1 and 30),
  scorer_device text not null check (char_length(scorer_device) between 8 and 64),
  creativity int not null check (creativity between 1 and 10),
  aesthetics int not null check (aesthetics between 1 and 10),
  blessing int not null check (blessing between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (artwork_id, scorer_device)
);

alter table public.artworks enable row level security;
alter table public.scores enable row level security;

-- 作品：所有人可看（不含 device_id 欄位）、截止前可上傳、不可修改/刪除
revoke all on public.artworks from anon, authenticated;
grant select (id, nickname, team, title, image_data, created_at) on public.artworks to anon, authenticated;
grant insert (nickname, team, title, image_data, device_id) on public.artworks to anon, authenticated;

drop policy if exists artworks_select on public.artworks;
create policy artworks_select on public.artworks
  for select to anon, authenticated using (true);

drop policy if exists artworks_insert on public.artworks;
create policy artworks_insert on public.artworks
  for insert to anon, authenticated
  with check (now() < timestamptz '2027-01-11 02:00:00+00');

-- 評分：截止前看不到任何分數（自己給的分存在自己手機/瀏覽器裡），
-- 截止後所有人可看結果；截止前可新增/修改自己的評分，不能評自己的作品
revoke all on public.scores from anon, authenticated;
grant select on public.scores to anon, authenticated;
grant insert (artwork_id, scorer_nickname, scorer_device, creativity, aesthetics, blessing) on public.scores to anon, authenticated;
grant update (scorer_nickname, creativity, aesthetics, blessing, updated_at) on public.scores to anon, authenticated;

drop policy if exists scores_select on public.scores;
create policy scores_select on public.scores
  for select to anon, authenticated
  using (now() >= timestamptz '2027-01-11 02:00:00+00');

drop policy if exists scores_insert on public.scores;
create policy scores_insert on public.scores
  for insert to anon, authenticated
  with check (
    now() < timestamptz '2027-01-11 02:00:00+00'
    and not exists (
      select 1 from public.artworks a
      where a.id = artwork_id and a.device_id = scorer_device
    )
  );

drop policy if exists scores_update on public.scores;
create policy scores_update on public.scores
  for update to anon, authenticated
  using (now() < timestamptz '2027-01-11 02:00:00+00')
  with check (
    now() < timestamptz '2027-01-11 02:00:00+00'
    and not exists (
      select 1 from public.artworks a
      where a.id = artwork_id and a.device_id = scorer_device
    )
  );
