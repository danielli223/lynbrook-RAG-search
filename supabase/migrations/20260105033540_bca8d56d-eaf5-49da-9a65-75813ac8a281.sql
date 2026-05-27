-- Enable the pg_net extension for HTTP calls from triggers
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- Create function to call the auto-sync edge function
CREATE OR REPLACE FUNCTION public.trigger_auto_sync_to_openai()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  edge_function_url TEXT;
  payload JSONB;
BEGIN
  -- Only sync if markdown content exists
  IF NEW.markdown IS NOT NULL THEN
    edge_function_url := 'https://bmrfxuqqizxzkuiizwmi.supabase.co/functions/v1/auto-sync-page';
    
    payload := jsonb_build_object(
      'url', NEW.url,
      'title', NEW.title,
      'markdown', NEW.markdown,
      'content_hash', NEW.content_hash
    );
    
    -- Make async HTTP call to edge function
    PERFORM extensions.http_post(
      edge_function_url,
      payload::text,
      'application/json'
    );
    
    RAISE LOG 'Auto-sync triggered for page: %', NEW.url;
  END IF;
  
  RETURN NEW;
END;
$$;

-- Create trigger for INSERT
DROP TRIGGER IF EXISTS auto_sync_page_insert ON public.pages;
CREATE TRIGGER auto_sync_page_insert
  AFTER INSERT ON public.pages
  FOR EACH ROW
  EXECUTE FUNCTION public.trigger_auto_sync_to_openai();

-- Create trigger for UPDATE (only when markdown changes)
DROP TRIGGER IF EXISTS auto_sync_page_update ON public.pages;
CREATE TRIGGER auto_sync_page_update
  AFTER UPDATE ON public.pages
  FOR EACH ROW
  WHEN (OLD.content_hash IS DISTINCT FROM NEW.content_hash)
  EXECUTE FUNCTION public.trigger_auto_sync_to_openai();