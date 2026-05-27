-- 1) Enable pgvector extension
create extension if not exists vector;

-- 2) Create table public.pages
create table public.pages (
  id uuid primary key default gen_random_uuid(),
  url text unique not null,
  title text,
  markdown text,
  crawled_at timestamptz not null default now(),
  content_hash text
);

-- 3) Create table public.chunks
create table public.chunks (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.pages(id) on delete cascade,
  chunk_index int not null,
  heading_path text,
  text text not null,
  url text not null,
  title text,
  crawled_at timestamptz not null default now(),
  embedding vector(1536) not null,
  unique (page_id, chunk_index)
);

-- 4) Add indexes
create index idx_pages_url on public.pages using btree (url);
create index idx_chunks_page_id on public.chunks using btree (page_id);
create index idx_chunks_embedding on public.chunks using ivfflat (embedding vector_cosine_ops) with (lists = 100);

-- 5) Enable RLS
alter table public.pages enable row level security;
alter table public.chunks enable row level security;

-- RLS policies for pages - SELECT only for anon + authenticated
create policy "Allow public read access on pages"
on public.pages
for select
to anon, authenticated
using (true);

-- RLS policies for chunks - SELECT only for anon + authenticated
create policy "Allow public read access on chunks"
on public.chunks
for select
to anon, authenticated
using (true);