import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface PageInput {
  url: string;
  title: string;
  markdown: string;
  content_hash?: string;
}

interface IngestRequest {
  token: string;
  pages: PageInput[];
  vector_store_id?: string; // Optional: reuse existing vector store
}

const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY');

// Helper to create or get vector store
async function getOrCreateVectorStore(existingId?: string): Promise<string> {
  if (existingId) {
    // Verify it exists
    const response = await fetch(`https://api.openai.com/v1/vector_stores/${existingId}`, {
      headers: { 'Authorization': `Bearer ${OPENAI_API_KEY}` },
    });
    if (response.ok) {
      console.log('Using existing vector store:', existingId);
      return existingId;
    }
    console.log('Existing vector store not found, creating new one');
  }

  // Create new vector store
  const response = await fetch('https://api.openai.com/v1/vector_stores', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: 'Lynbrook School Content',
      expires_after: { anchor: 'last_active_at', days: 30 },
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to create vector store: ${error}`);
  }

  const data = await response.json();
  console.log('Created new vector store:', data.id);
  return data.id;
}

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

// Helper to add files to vector store
async function addFilesToVectorStore(vectorStoreId: string, fileIds: string[]): Promise<void> {
  // Use batch endpoint for efficiency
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
  const maxAttempts = 60; // 5 minutes max

  while (status === 'in_progress' && attempts < maxAttempts) {
    await new Promise(resolve => setTimeout(resolve, 5000)); // Wait 5 seconds
    
    const statusResponse = await fetch(
      `https://api.openai.com/v1/vector_stores/${vectorStoreId}/file_batches/${batch.id}`,
      { headers: { 'Authorization': `Bearer ${OPENAI_API_KEY}` } }
    );

    if (statusResponse.ok) {
      const statusData = await statusResponse.json();
      status = statusData.status;
      console.log(`Batch status: ${status}, files: ${statusData.file_counts?.completed || 0}/${fileIds.length}`);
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
    const INGEST_API_TOKEN = Deno.env.get("INGEST_API_TOKEN");
    if (!INGEST_API_TOKEN) {
      console.error("INGEST_API_TOKEN not configured");
      return new Response(JSON.stringify({ error: "Server misconfigured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!OPENAI_API_KEY) {
      console.error("OPENAI_API_KEY not configured");
      return new Response(JSON.stringify({ error: "OpenAI API key not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body: IngestRequest = await req.json();

    // Validate token
    if (body.token !== INGEST_API_TOKEN) {
      console.warn("Invalid ingest token provided");
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Validate pages array
    if (!Array.isArray(body.pages) || body.pages.length === 0) {
      return new Response(JSON.stringify({ error: "pages array is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`Starting OpenAI File Search ingest for ${body.pages.length} pages`);

    // Get or create vector store
    const vectorStoreId = await getOrCreateVectorStore(body.vector_store_id);

    // Upload each page as a file
    const fileIds: string[] = [];
    let pagesProcessed = 0;

    for (const page of body.pages) {
      try {
        // Create file content with metadata
        const fileContent = `Title: ${page.title}
URL: ${page.url}
---

${page.markdown}`;

        // Create a safe filename from the URL
        const safeFilename = page.url
          .replace(/^https?:\/\//, '')
          .replace(/[^a-zA-Z0-9]/g, '_')
          .substring(0, 100) + '.txt';

        console.log(`Uploading: ${page.title} (${safeFilename})`);
        const fileId = await uploadFile(fileContent, safeFilename);
        fileIds.push(fileId);
        pagesProcessed++;

        // Log progress every 10 pages
        if (pagesProcessed % 10 === 0) {
          console.log(`Progress: ${pagesProcessed}/${body.pages.length} pages uploaded`);
        }
      } catch (error) {
        console.error(`Error uploading page ${page.url}:`, error);
        // Continue with other pages
      }
    }

    if (fileIds.length === 0) {
      return new Response(
        JSON.stringify({ error: "No files were successfully uploaded" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Add all files to vector store
    console.log(`Adding ${fileIds.length} files to vector store...`);
    await addFilesToVectorStore(vectorStoreId, fileIds);

    console.log(`Ingest complete: ${pagesProcessed} pages uploaded to vector store ${vectorStoreId}`);

    return new Response(
      JSON.stringify({
        ok: true,
        vector_store_id: vectorStoreId,
        pages_processed: pagesProcessed,
        files_uploaded: fileIds.length,
        message: `Successfully ingested ${pagesProcessed} pages. Save this vector_store_id: ${vectorStoreId}`,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Ingest error:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
