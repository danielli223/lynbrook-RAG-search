import { ChatMessage } from "@/components/ChatMessage";
import { ChatInput } from "@/components/ChatInput";
import { TypingIndicator } from "@/components/TypingIndicator";
import { Search } from "lucide-react";
import { useChat } from "@/hooks/use-chat";

const Index = () => {
  const { messages, isTyping, send } = useChat();
  const hasMessages = messages.length > 0;

  return (
    <div className="flex flex-col min-h-screen bg-background">
      <header className="flex items-center gap-2 p-4 bg-[hsl(211,94%,20%)]">
        <div className="flex items-center gap-2 text-white">
          <Search className="w-5 h-5" />
          <span className="font-semibold">Lynbrook AI Search</span>
        </div>
      </header>

      <main className="flex-1 flex flex-col">
        {!hasMessages ? (
          <div className="flex-1 flex flex-col items-center justify-center px-4 pb-32">
            <h1 className="text-3xl md:text-4xl font-semibold text-foreground text-center mb-8">
              What Do You Want To Know About Lynbrook?
            </h1>
            <ChatInput onSend={send} />
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-4">
              <div className="max-w-2xl mx-auto space-y-4">
                {messages.map((message, index) => (
                  <ChatMessage
                    key={index}
                    role={message.role}
                    content={message.content}
                    citations={message.citations}
                  />
                ))}
                {isTyping && <TypingIndicator />}
              </div>
            </div>
            <div className="sticky bottom-0 p-4 bg-[hsl(211,94%,20%)]">
              <ChatInput onSend={send} disabled={isTyping} />
            </div>
          </>
        )}
      </main>
    </div>
  );
};

export default Index;
