import { cn } from "@/lib/utils";
import { ExternalLink } from "lucide-react";

interface Citation {
  chunk_id: string;
  url: string;
  title: string;
  section: string;
}

interface ChatMessageProps {
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
}

const cleanUrl = (url: string): { cleanedUrl: string; trailingChars: string } => {
  // Remove trailing punctuation that's likely not part of the URL
  const trailingPunctuation = /[).,;:!?'">\]]+$/;
  const match = url.match(trailingPunctuation);
  if (match) {
    return {
      cleanedUrl: url.slice(0, -match[0].length),
      trailingChars: match[0]
    };
  }
  return { cleanedUrl: url, trailingChars: '' };
};

const renderContentWithLinks = (text: string) => {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  
  return parts.map((part, index) => {
    if (part.match(/^https?:\/\//)) {
      const { cleanedUrl, trailingChars } = cleanUrl(part);
      return (
        <span key={index}>
          <a
            href={cleanedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline hover:opacity-80 transition-opacity"
          >
            {cleanedUrl}
          </a>
          {trailingChars}
        </span>
      );
    }
    return part;
  });
};

export const ChatMessage = ({ role, content, citations }: ChatMessageProps) => {
  const isUser = role === "user";

  return (
    <div
      className={cn(
        "animate-fade-in flex w-full",
        isUser ? "justify-end" : "justify-start"
      )}
    >
      <div
        className={cn(
          "max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed",
          isUser
            ? "bg-chat-user text-chat-user-foreground"
            : "bg-chat-ai text-chat-ai-foreground"
        )}
      >
        <div className="whitespace-pre-wrap">{renderContentWithLinks(content)}</div>
        
        {/* Citations */}
        {citations && citations.length > 0 && (
          <div className="mt-3 pt-3 border-t border-border/30">
            <p className="text-xs font-medium mb-2 opacity-70">Sources:</p>
            <div className="space-y-1.5">
              {citations.map((citation, i) => (
                <a
                  key={i}
                  href={citation.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs hover:underline opacity-80 hover:opacity-100 transition-opacity"
                >
                  <ExternalLink className="h-3 w-3 flex-shrink-0" />
                  <span className="truncate">
                    {citation.title}
                    {citation.section && ` — ${citation.section}`}
                  </span>
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
