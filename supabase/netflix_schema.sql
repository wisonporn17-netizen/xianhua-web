-- เซียนหัว Xianhua: ตารางสำหรับละครสั้น AI (แนว Netflix)
-- รันใน Supabase -> SQL Editor ครั้งเดียว (ตารางนิยายเสียงเดิมไม่ถูกแตะ)

create table if not exists series (
  id text primary key,
  title text not null,
  subtitle text default '',
  description text default '',
  poster_url text default '',
  backdrop_url text default '',
  genres text[] default '{}',
  is_featured boolean default false,
  created_at timestamptz default now()
);

create table if not exists video_episodes (
  id text primary key,
  series_id text not null references series(id) on delete cascade,
  ep_num int not null,
  title text not null,
  description text default '',
  thumbnail_url text default '',
  duration_sec int default 0,
  access_level text not null default 'premium' check (access_level in ('free','member','premium')),
  created_at timestamptz default now(),
  unique (series_id, ep_num)
);

-- ลิงก์ไฟล์วิดีโอแยกตาราง: ไม่เปิดให้ใครอ่านตรงๆ มีแต่เซิร์ฟเวอร์และแอดมิน
create table if not exists video_sources (
  episode_id text primary key references video_episodes(id) on delete cascade,
  video_url text not null
);

alter table series enable row level security;
alter table video_episodes enable row level security;
alter table video_sources enable row level security;

drop policy if exists "public read series" on series;
create policy "public read series" on series for select using (true);
drop policy if exists "public read video_episodes" on video_episodes;
create policy "public read video_episodes" on video_episodes for select using (true);

drop policy if exists "admin all series" on series;
create policy "admin all series" on series for all
  using ((auth.jwt() ->> 'email') = 'wisonporn2517@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'wisonporn2517@gmail.com');
drop policy if exists "admin all video_episodes" on video_episodes;
create policy "admin all video_episodes" on video_episodes for all
  using ((auth.jwt() ->> 'email') = 'wisonporn2517@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'wisonporn2517@gmail.com');
drop policy if exists "admin all video_sources" on video_sources;
create policy "admin all video_sources" on video_sources for all
  using ((auth.jwt() ->> 'email') = 'wisonporn2517@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'wisonporn2517@gmail.com');
