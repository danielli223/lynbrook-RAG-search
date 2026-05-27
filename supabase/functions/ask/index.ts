import "https://deno.land/x/xhr@0.1.0/mod.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY');
const VECTOR_STORE_ID = Deno.env.get('OPENAI_VECTOR_STORE_ID');

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  // Only allow POST
  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed' }),
      { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    // Basic request size limit (100KB)
    const contentLength = req.headers.get('content-length');
    if (contentLength && parseInt(contentLength) > 100000) {
      return new Response(
        JSON.stringify({ error: 'Request too large' }),
        { status: 413, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { question } = await req.json();

    // Validate input
    if (!question || typeof question !== 'string' || question.trim() === '') {
      return new Response(
        JSON.stringify({ error: 'Question is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!OPENAI_API_KEY) {
      console.error('OPENAI_API_KEY is not configured');
      return new Response(
        JSON.stringify({ error: 'Server configuration error' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!VECTOR_STORE_ID) {
      console.error('OPENAI_VECTOR_STORE_ID is not configured');
      return new Response(
        JSON.stringify({ error: 'Vector store not configured. Please run the ingest function first.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('Processing question with OpenAI File Search:', question);

    // Use the Responses API with file_search tool
    const systemPrompt = `You are a helpful assistant for Lynbrook High School. Your job is to answer questions using ONLY the provided source documents from the school's parent portal and website.

CRITICAL INSTRUCTIONS:
1. **USE THE FILE SEARCH RESULTS** - Base your answers on the documents retrieved by the file_search tool.
2. **Be accurate** - Quote information accurately from the sources.
3. **ALWAYS cite sources with the EXACT URL** - Each source document contains a "URL:" line near the top. You MUST extract and include this URL in your citations.
4. **Admit uncertainty** - If the information isn't in the sources, say "I don't have that information in my sources."

Guidelines:
- Be conversational and helpful
- If asked about yourself, explain that you're an AI assistant that helps answer questions about Lynbrook High School based on the parent portal
- Keep answers concise but informative

CRITICAL: After your answer, you MUST provide citations in this exact JSON format on a new line:
CITATIONS_JSON: [{"title": "Page Title", "section": "Relevant Section", "url": "https://exact-url-from-document"}]

IMPORTANT: The URL must be the EXACT URL found in the "URL:" field at the top of each source document. Do not make up URLs.`;

    const responsesPayload = {
      model: 'gpt-4o-mini',
      input: question.trim(),
      instructions: systemPrompt,
      tools: [
        {
          type: 'file_search',
          vector_store_ids: [VECTOR_STORE_ID],
          max_num_results: 20,
        }
      ],
    };

    console.log('Calling OpenAI Responses API with file_search...');
    const responsesResponse = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(responsesPayload),
    });

    if (!responsesResponse.ok) {
      const errorText = await responsesResponse.text();
      console.error('Responses API error:', responsesResponse.status, errorText);
      return new Response(
        JSON.stringify({ error: 'Failed to generate answer' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const responsesData = await responsesResponse.json();
    console.log('Responses API response received');

    interface FileSearchResult {
      filename?: string;
      text?: string;
    }
    interface ParsedCitation {
      url?: string;
      title?: string;
      section?: string;
    }
    interface Citation {
      url: string;
      title: string;
      section: string;
    }

    // Extract the text output from the response
    let fullResponse = '';
    let fileSearchResults: FileSearchResult[] = [];

    for (const item of responsesData.output || []) {
      if (item.type === 'message') {
        for (const content of item.content || []) {
          if (content.type === 'output_text') {
            fullResponse = content.text;
          }
        }
      }
      if (item.type === 'file_search_call') {
        fileSearchResults = item.results || [];
      }
    }

    // Also check for file_search results in the response
    if (responsesData.output) {
      for (const item of responsesData.output) {
        if (item.type === 'file_search_call' && item.results) {
          fileSearchResults = item.results;
        }
      }
    }

    console.log(`File search returned ${fileSearchResults.length} results`);
    console.log('Response preview:', fullResponse.substring(0, 300));

    // Parse answer and citations
    let answer = fullResponse;
    let citations: Citation[] = [];

    const citationsMatch = fullResponse.match(/CITATIONS_JSON:\s*(\[[\s\S]*?\])/);
    if (citationsMatch) {
      try {
        const parsedCitations = JSON.parse(citationsMatch[1]);
        answer = fullResponse.replace(/CITATIONS_JSON:[\s\S]*$/, '').trim();
        
        // Use the parsed citations directly or enhance with file search results
        citations = parsedCitations.map((c: ParsedCitation) => {
          const matchingResult = fileSearchResults.find((r) =>
            (c.title && r.filename?.includes(c.title.toLowerCase())) ||
            (c.title && r.text?.includes(c.title))
          );

          return {
            url: c.url || matchingResult?.filename || '',
            title: c.title || 'Untitled',
            section: c.section || '',
          };
        }).filter((c: Citation) => c.title);
      } catch (e) {
        console.error('Failed to parse citations:', e);
        answer = fullResponse.replace(/CITATIONS_JSON:[\s\S]*$/, '').trim();
        
        // Fall back to using file search results as citations
        citations = fileSearchResults.slice(0, 5).map((r) => ({
          url: r.filename || '',
          title: r.filename?.split('/').pop()?.replace(/\.txt$/, '') || 'Source',
          section: '',
        }));
      }
    } else if (fileSearchResults.length > 0) {
      // No explicit citations, use file search results
      citations = fileSearchResults.slice(0, 3).map((r) => ({
        url: r.filename || '',
        title: r.filename?.split('/').pop()?.replace(/\.txt$/, '') || 'Source',
        section: '',
      }));
    }

    return new Response(
      JSON.stringify({ answer, citations }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error in ask function:', error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
