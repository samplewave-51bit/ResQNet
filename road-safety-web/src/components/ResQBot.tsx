import { useState } from 'react';
import { Bot, MessageSquare, Send, ShieldCheck, X } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth-context';

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user';
  text: string;
}

const ROLE_QUICK_PROMPTS: Record<string, string[]> = {
  BYSTANDER: ['How do I send an SOS?', 'First aid while waiting?', 'What does Wave 0 mean?'],
  AMBULANCE: ['How does atomic claim work?', 'What does Wave 0 mean?', 'Check live unit readiness'],
  PROFESSIONAL: ['How does license verification work?', 'First aid while waiting?', 'Check live unit readiness'],
  ADMIN: ['Explain min 2 grid readiness', 'Check live unit readiness', 'What does Wave 0 mean?'],
  VISITOR: ['How do I send an SOS?', 'What does Wave 0 mean?', 'Check live unit readiness'],
};

export function ResQBot() {
  const { token, user } = useAuth();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const roleKey = user?.role ?? 'VISITOR';
  const quickPrompts = ROLE_QUICK_PROMPTS[roleKey] ?? ROLE_QUICK_PROMPTS.VISITOR!;

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'bot',
      text: user
        ? `Hi ${user.name}! I'm ResQBot (${user.role} assistant). Ask me anything about ResQNet workflows, live readiness, or crash-scene first aid.`
        : "Hi! I'm ResQBot, your dedicated ResQNet assistant. Ask me how SOS dispatch, Wave 0 rings, or emergency care workflows work.",
    },
  ]);

  const sendMessage = async (textToSend = input) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await api.askAssistant(trimmed, token);
      setMessages((prev) => [
        ...prev,
        { id: `b-${Date.now()}`, sender: 'bot', text: res.reply },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          sender: 'bot',
          text: 'Unable to reach ResQBot right now. Please check your connection.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed bottom-4 left-4 z-[1200]">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open ResQBot assistant"
          className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-4 py-3 text-xs font-bold text-white shadow-lg hover:bg-slate-800 dark:bg-rose-600 dark:hover:bg-rose-500 transition-transform hover:scale-105"
        >
          <MessageSquare className="h-4 w-4" />
          ResQBot Help
        </button>
      ) : (
        <div
          role="dialog"
          aria-label="ResQBot Assistant"
          className="w-80 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 overflow-hidden flex flex-col"
        >
          <div className="flex items-center justify-between bg-slate-900 dark:bg-slate-950 px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-rose-400" />
              <div>
                <p className="text-xs font-extrabold">ResQBot Assistant</p>
                <p className="text-[10px] text-slate-300 flex items-center gap-1">
                  <ShieldCheck className="h-3 w-3 text-emerald-400" />
                  ResQNet-Scoped • {user ? user.role : 'Guest'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close ResQBot"
              className="rounded-lg p-1 text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto p-3.5 space-y-2.5 bg-slate-50 dark:bg-slate-950/60">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                  m.sender === 'user'
                    ? 'ml-8 bg-slate-900 text-white dark:bg-rose-600'
                    : 'mr-6 border border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                {m.text}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5 border-t border-slate-200 dark:border-slate-800 px-3 py-2 bg-white dark:bg-slate-900">
            {quickPrompts.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendMessage(q)}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="flex items-center gap-2 border-t border-slate-200 dark:border-slate-800 p-2.5 bg-white dark:bg-slate-900"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about ResQNet or first aid..."
              className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
