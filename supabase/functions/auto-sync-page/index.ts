import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY');
const OPENAI_VECTOR_STORE_ID = Deno.env.get('OPENAI_VECTOR_STORE_ID');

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
    console.error('OpenAI file upload error:', error);
    throw new Error(`Failed to upload file: ${error}`);
  }

  const data = await response.json();
  console.log(`Uploaded file: ${filename} -> ${data.id}`);
  return data.id;
}

async function addFileToVectorStore(vectorStoreId: string, fileId: string): Promise<void> {
  const response = await fetch(`https://api.openai.com/v1/vector_stores/${vectorStoreId}/files`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
      'OpenAI-Beta': 'assistants=v2',
    },
    body: JSON.stringify({ file_id: fileId }),
  });

  if (!response.ok) {
    const error = await response.text();
    console.error('Vector store add error:', error);
    throw new Error(`Failed to add file to vector store: ${error}`);
  }

  console.log(`Added file ${fileId} to vector store ${vectorStoreId}`);
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    if (!OPENAI_API_KEY || !OPENAI_VECTOR_STORE_ID) {
      throw new Error('Missing OpenAI configuration');
    }

    const payload = await req.json();
    console.log('Received webhook payload:', JSON.stringify(payload, null, 2));

    // Handle both direct calls and database webhook format
    const record = payload.record || payload;
    
    if (!record.url || !record.markdown) {
      console.log('Skipping: missing url or markdown content');
      return new Response(JSON.stringify({ skipped: true, reason: 'missing content' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { url, title, markdown } = record;
    
    // Format content with metadata
    const fileContent = `URL: ${url}\nTitle: ${title || 'Untitled'}\n\n${markdown}`;
    
    // Create safe filename
    const safeFilename = url
      .replace(/^https?:\/\//, '')
      .replace(/[^a-zA-Z0-9]/g, '_')
      .substring(0, 100) + '.txt';

    console.log(`Processing page: ${url}`);

    // Upload to OpenAI
    const fileId = await uploadFile(fileContent, safeFilename);
    
    // Add to vector store
    await addFileToVectorStore(OPENAI_VECTOR_STORE_ID, fileId);

    console.log(`Successfully synced: ${url}`);

    return new Response(JSON.stringify({ 
      success: true, 
      url,
      fileId,
      message: 'Page synced to OpenAI vector store'
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Auto-sync error:', error);
    return new Response(JSON.stringify({ error: errorMessage }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
