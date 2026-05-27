-- Fix the function search path security warning
create or replace function match_chunks(
  query_embedding vector(1536),
  match_count int default 8
)
returns table (
  id uuid,
  text text,
  url text,
  title text,
  heading_path text,
  similarity float
)
language sql stable
security invoker
set search_path = public
as $$
  select
    chunks.id,
    chunks.text,
    chunks.url,
    chunks.title,
    chunks.heading_path,
    1 - (chunks.embedding <=> query_embedding) as similarity
  from chunks
  order by chunks.embedding <=> query_embedding
  limit match_count;
$$;