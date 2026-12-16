import { useEffect, useId, useRef, useState } from 'react';
import { Bot, RotateCcw, Send, Sparkles, User } from 'lucide-react';
import type { ChatMessage } from '../types';

interface ChatPanelProps {
  messages: ChatMessage[];
  busy: boolean;
  offline: boolean;
  onSend: (text: string) => Promise<void>;
  onReset: () => void;
}

const STARTER_PROMPTS = [
  'Who is in my network right now?',
  'Add Alice in NYC as a close friend of Bob in Austin (love)',
  'Who are the most connected people?',
  'Update Bob’s location to Seattle',
];

export function ChatPanel({
  messages,
  busy,
  offline,
  onSend,
  onReset,
}: ChatPanelProps) {
  const [input, setInput] = useState('');
  const headingId = useId();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy]);

  const submit = async (text: string) => {
    const cleaned = text.trim();
    if (!cleaned || busy || offline) return;
    setInput('');
    await onSend(cleaned);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submit(input);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submit(input);
    }
  };

  return (
    <section className="panel card chat-panel" aria-labelledby={headingId}>
      <div className="panel-header">
        <div>
          <h2 id={headingId} className="panel-title">
            AI Graph Agent
          </h2>
          <p className="panel-subtitle">
            Query, add, update, or delete relationships in plain English.
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            className="btn-icon"
            aria-label="Reset conversation history"
            disabled={busy}
            onClick={onReset}
          >
            <RotateCcw size={17} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="chat-messages" role="log" aria-live="polite" aria-relevant="additions">
        {messages.length === 0 ? (
          <div className="chat-empty">
            <div className="chat-empty-icon" aria-hidden="true">
              <Sparkles size={28} />
            </div>
            <p className="chat-empty-title">Ask or tell your Graph Agent anything</p>
            <p className="muted">
              Full CRUD enabled — great for quick voice typing on mobile.
            </p>
            <div className="starter-grid">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="starter-chip"
                  disabled={busy || offline}
                  onClick={() => void submit(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <article key={msg.id} className={`chat-bubble chat-${msg.role}`}>
              <div className="chat-avatar" aria-hidden="true">
                {msg.role === 'user' ? <User size={16} /> : <Bot size={16} />}
              </div>
              <div className="chat-content">
                <p className="chat-text">{msg.content}</p>
                {msg.mutated && (
                  <span className="mutated-pill">Graph updated</span>
                )}
              </div>
            </article>
          ))
        )}

        {busy && (
          <div className="chat-bubble chat-assistant" aria-busy="true">
            <div className="chat-avatar" aria-hidden="true">
              <Bot size={16} />
            </div>
            <div className="chat-content">
              <p className="chat-thinking">Thinking & running graph tools…</p>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form className="chat-composer" onSubmit={handleFormSubmit}>
        <label htmlFor="chat-input" className="visually-hidden">
          Message the AI Graph Agent
        </label>
        <textarea
          id="chat-input"
          rows={1}
          placeholder={
            offline
              ? 'Offline — reconnect to chat with the AI Agent'
              : 'Ask a question or add/update a relationship…'
          }
          disabled={offline || busy}
          enterKeyHint="send"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <button
          type="submit"
          className="btn btn-primary btn-send"
          disabled={offline || busy || !input.trim()}
          aria-label="Send message"
        >
          <Send size={18} aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
