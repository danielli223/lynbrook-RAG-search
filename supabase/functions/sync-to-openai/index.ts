import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY');
const VECTOR_STORE_ID = Deno.env.get('OPENAI_VECTOR_STORE_ID');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

// Helper to upload a file to OpenAI
async function uploadFile(content: string, filename: string): Promise<string> {
  const formData = new FormData();
  const blob = new Blob([content], { type: 'text/plain' });
  formData.append('file', blob, filename);
  formData.append('purpose', 'assistants');

  const response = await fetch('https://api.openai.com/v1/files', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OPENAI_API_KEY}`,
    },
    body: formData,
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to upload file: ${error}`);
  }

  const data = await response.json();
  return data.id;
}

// Helper to add files to vector store in batches
async function addFilesToVectorStore(vectorStoreId: string, fileIds: string[]): Promise<void> {
  const response = await fetch(`https://api.openai.com/v1/vector_stores/${vectorStoreId}/file_batches`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file_ids: fileIds }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to add files to vector store: ${error}`);
  }

  const batch = await response.json();
  console.log('File batch created:', batch.id, 'status:', batch.status);

  // Poll for completion
  let status = batch.status;
  let attempts = 0;
  const maxAttempts = 120; // 10 minutes max

  while (status === 'in_progress' && attempts < maxAttempts) {
    await new Promise(resolve => setTimeout(resolve, 5000));
    
    const statusResponse = await fetch(
      `https://api.openai.com/v1/vector_stores/${vectorStoreId}/file_batches/${batch.id}`,
      { headers: { 'Authorization': `Bearer ${OPENAI_API_KEY}` } }
    );

    if (statusResponse.ok) {
      const statusData = await statusResponse.json();
      status = statusData.status;
      console.log(`Batch status: ${status}, completed: ${statusData.file_counts?.completed || 0}/${fileIds.length}`);
    }
    attempts++;
  }

  if (status !== 'completed') {
    console.warn(`Batch processing ended with status: ${status}`);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Validate required env vars
    if (!OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY not configured");
    }
    if (!VECTOR_STORE_ID) {
      throw new Error("OPENAI_VECTOR_STORE_ID not configured");
    }
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error("Supabase credentials not configured");
    }

    // Validate token
    const body = await req.json();
    const INGEST_API_TOKEN = Deno.env.get("INGEST_API_TOKEN");
    if (body.token !== INGEST_API_TOKEN) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Create Supabase client
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Fetch all pages from database
    console.log('Fetching pages from database...');
    const { data: pages, error: dbError } = await supabase
      .from('pages')
      .select('url, title, markdown')
      .not('markdown', 'is', null);

    if (dbError) {
      throw new Error(`Database error: ${dbError.message}`);
    }

    if (!pages || pages.length === 0) {
      return new Response(JSON.stringify({ error: "No pages found in database" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`Found ${pages.length} pages to sync to OpenAI vector store`);

    // Upload each page as a file
    const fileIds: string[] = [];
    let pagesProcessed = 0;
    const errors: string[] = [];

    for (const page of pages) {
      try {
        if (!page.markdown || page.markdown.trim().length === 0) {
          console.log(`Skipping empty page: ${page.url}`);
          continue;
        }

        // Create file content with metadata
        const fileContent = `Title: ${page.title || 'Untitled'}
URL: ${page.url}
---

${page.markdown}`;

        // Create a safe filename from the URL
        const safeFilename = page.url
          .replace(/^https?:\/\//, '')
          .replace(/[^a-zA-Z0-9]/g, '_')
          .substring(0, 100) + '.txt';

        console.log(`Uploading: ${page.title || page.url}`);
        const fileId = await uploadFile(fileContent, safeFilename);
        fileIds.push(fileId);
        pagesProcessed++;

        // Log progress every 10 pages
        if (pagesProcessed % 10 === 0) {
          console.log(`Progress: ${pagesProcessed}/${pages.length} pages uploaded`);
        }
      } catch (error) {
        const errorMsg = `Error uploading page ${page.url}: ${error}`;
        console.error(errorMsg);
        errors.push(errorMsg);
      }
    }

    if (fileIds.length === 0) {
      return new Response(
        JSON.stringify({ error: "No files were successfully uploaded", errors }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Add all files to vector store in batches of 100
    console.log(`Adding ${fileIds.length} files to vector store ${VECTOR_STORE_ID}...`);
    
    const batchSize = 100;
    for (let i = 0; i < fileIds.length; i += batchSize) {
      const batch = fileIds.slice(i, i + batchSize);
      console.log(`Processing batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(fileIds.length / batchSize)}`);
      await addFilesToVectorStore(VECTOR_STORE_ID, batch);
    }

    console.log(`Sync complete: ${pagesProcessed} pages uploaded to vector store`);

    return new Response(
      JSON.stringify({
        ok: true,
        vector_store_id: VECTOR_STORE_ID,
        pages_processed: pagesProcessed,
        files_uploaded: fileIds.length,
        errors: errors.length > 0 ? errors : undefined,
        message: `Successfully synced ${pagesProcessed} pages from database to OpenAI vector store`,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Sync error:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
