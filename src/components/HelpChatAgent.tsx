import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Sparkles,
  X,
  Send,
  Loader2,
  RotateCcw,
  Lightbulb,
  MessageCircle,
  WifiOff,
  RefreshCw,
} from 'lucide-react';
import { askHelpAgent, type HelpChatContext, type HelpChatMessage } from '../lib/api';

export interface HelpChatAgentProps {
  context: HelpChatContext;
  isOnline: boolean;
}

const SHORTHAND_CHEAT_SHEET = [
  ['r.oil / ref.oil', 'Refined Oil'],
  ['m.oil / sarso tel', 'Mustard Oil'],
  ['g.oil / c.oil', 'Groundnut / Coconut Oil'],
  ['t.dal / arhar', 'Toor Dal'],
  ['m.dal / ms.dal', 'Moong / Masoor Dal'],
  ['ch.dal / u.dal', 'Chana / Urad Dal'],
  ['b.rice', 'Basmati Rice'],
  ['h.pwd / d.pwd / c.pwd', 'Turmeric / Coriander / Chilli Pwd'],
  ['g.masala', 'Garam Masala'],
  ['b.salt / r.salt', 'Black / Rock Salt'],
];

const TIPS_BY_STAGE: Record<number, { title: string; tips: string[] }> = {
  1: {
    title: 'Plan (Step 1)',
    tips: [
      'Tap Multiple, Voice, or Scan list to add items fast; tap + Add item only when typing manually.',
      'Repeated items like Sugar 1 kg + 2 kg always ask Combine or Keep Separate.',
      'Short forms like r.oil and m.oil expand automatically to Refined Oil and Mustard Oil.',
      'Use Templates to copy saved items into this trip without changing your saved list.',
    ],
  },
  2: {
    title: 'Compare (Step 2)',
    tips: [
      'Compare AI Est. (indigo), Online (sky), and Local (emerald) side by side.',
      'Tap Nearby shops & local markets to expand genuine store names for your PIN code.',
      'Tap + Log local quote on any row to save a real shop rate for future trips.',
    ],
  },
  3: {
    title: 'Shop (Step 3)',
    tips: [
      'Tap Scan bill once in the top banner to scan receipts and auto-update items.',
      'Tap + Add extra item for unplanned buys — extras show at the top labeled Extra.',
      'Scanned bill rows use compact icon buttons: Check items, Edit/Fix, and Delete (inline ✓/✕).',
    ],
  },
  4: {
    title: 'Complete (Step 4)',
    tips: [
      'Check Bill opens a simple Yes/No tick checklist with Bill Total, Planned, and Ready totals.',
      'Editing, verifying, or deleting any bill auto-recalculates your trip totals cleanly.',
      'When adding a final bill, Shop Name & Total Bill stay visible right at the top.',
    ],
  },
};

function getStarterPrompts(context: HelpChatContext): string[] {
  if (context.tab === 'shopping') {
    if (context.stage === 1) {
      return [
        'How do I add items fastest?',
        'How do r.oil / m.oil shortcuts work?',
        'How do I combine repeated items?',
      ];
    }
    if (context.stage === 2) {
      return [
        'How do I read the Compare colors?',
        'How do I find nearby real shops?',
        'How do I log a local shop price?',
      ];
    }
    if (context.stage === 3) {
      return [
        'I scanned a wrong bill — how to delete?',
        'Where did my extra item go?',
        'How does Yes/No Bill Check work?',
      ];
    }
    if (context.stage === 4) {
      return [
        'How do I fix a bill total mismatch?',
        'How does editing a bill update purchases?',
        'How do I finish this trip cleanly?',
      ];
    }
  }
  return [
    'How does a trip work step by step?',
    'What shortcuts work like r.oil?',
    'How do I avoid duplicate oil items?',
  ];
}

export const HelpChatAgent: React.FC<HelpChatAgentProps> = ({ context, isOnline }) => {
  const [open, setOpen] = useState(false);
  const [activeView, setActiveView] = useState<'chat' | 'tips'>('chat');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<HelpChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const stageLabel =
    context.tab === 'shopping'
      ? context.stage === 1
        ? 'Plan'
        : context.stage === 2
        ? 'Compare'
        : context.stage === 3
        ? 'Shop'
        : context.stage === 4
        ? 'Complete'
        : 'Trip'
      : context.tab
      ? context.tab.charAt(0).toUpperCase() + context.tab.slice(1)
      : 'Guide';

  const starterPrompts = useMemo(() => getStarterPrompts(context), [context.tab, context.stage]);
  const currentTips = TIPS_BY_STAGE[context.stage || 1] || TIPS_BY_STAGE[1];

  useEffect(() => {
    if (open && activeView === 'chat') {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      window.setTimeout(() => inputRef.current?.focus(), 120);
    }
  }, [open, activeView, messages.length, loading]);

  const sendQuestion = async (rawText: string, isRetry = false) => {
    const text = rawText.trim();
    if (!text || loading) return;
    setError(null);
    setLastFailedQuestion(null);
    if (!isOnline) {
      setError('You are offline. Switch to Quick Tips for instant help.');
      return;
    }

    const nextMessages: HelpChatMessage[] = isRetry
      ? messages
      : [...messages, { role: 'user', text }];
    if (!isRetry) {
      setMessages(nextMessages);
      setInput('');
    }
    setLoading(true);
    try {
      const res = await askHelpAgent(nextMessages, context);
      setMessages((prev) => [...prev, { role: 'assistant', text: res.reply }]);
    } catch (err) {
      setLastFailedQuestion(text);
      setError(
        err instanceof Error
          ? err.message
          : 'Could not reach AI guide. Tap Retry or open Quick Tips.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {/* Gradient circular floating Bot launcher with subtle pulse accent */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open AI Help Guide"
          title="AI Help & Tips"
          className="fixed bottom-[84px] right-4 lg:bottom-6 lg:right-6 z-40 group w-[54px] h-[54px] rounded-full bg-gradient-to-br from-indigo-600 via-violet-600 to-sky-500 text-white shadow-xl shadow-indigo-600/35 ring-2 ring-white/80 dark:ring-[#151C25] flex items-center justify-center cursor-pointer transition-transform hover:scale-105 active:scale-95"
        >
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-gradient-to-br from-indigo-500 to-sky-400 opacity-35 animate-ping [animation-duration:2.8s] pointer-events-none"
          />
          <Bot className="relative w-6 h-6 shrink-0" />
          <Sparkles
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 w-4 h-4 p-0.5 rounded-full bg-amber-400 text-amber-950 shadow-sm"
          />
        </button>
      )}

      {/* Slide-up floating AI chat drawer over the app */}
      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="AI Help Guide"
          className="fixed bottom-[76px] right-3 left-3 sm:left-auto sm:right-6 lg:bottom-6 z-50 sm:w-[376px] max-h-[72vh] flex flex-col rounded-3xl bg-white dark:bg-[#151C25] border border-indigo-500/20 dark:border-indigo-400/25 shadow-2xl overflow-hidden sm-fade-up"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-gradient-to-r from-indigo-600 via-violet-600 to-sky-600 text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-white/18 flex items-center justify-center shrink-0">
                <Bot className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-extrabold leading-tight truncate">AI Help Guide</p>
                <p className="text-[11px] text-white/85 leading-tight truncate">
                  {stageLabel} · Fast answers &amp; tips
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {activeView === 'chat' && messages.length > 0 && (
                <button
                  type="button"
                  title="Clear chat"
                  aria-label="Clear chat"
                  onClick={() => {
                    setMessages([]);
                    setError(null);
                  }}
                  className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                title="Close help"
                aria-label="Close AI Help Guide"
                onClick={() => setOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Compact Chat / Quick Tips switch */}
          <div className="px-3 py-2 bg-[#F4F6F9] dark:bg-[#0D1218] border-b border-[#111827]/8 dark:border-white/10 grid grid-cols-2 gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveView('chat')}
              className={`min-h-[34px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                activeView === 'chat'
                  ? 'bg-white dark:bg-[#1E2833] text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-[#5B6472] dark:text-[#9CA7B5]'
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              AI Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveView('tips')}
              className={`min-h-[34px] rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                activeView === 'tips'
                  ? 'bg-white dark:bg-[#1E2833] text-amber-700 dark:text-amber-300 shadow-xs'
                  : 'text-[#5B6472] dark:text-[#9CA7B5]'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" />
              Quick Tips
            </button>
          </div>

          {/* Body */}
          {activeView === 'chat' ? (
            <>
              <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5">
                {!isOnline && (
                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex items-center gap-2">
                    <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    <span>Offline right now — try the Quick Tips tab.</span>
                  </div>
                )}

                {messages.length === 0 ? (
                  <div className="space-y-3 py-1">
                    <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3 text-xs text-[#374151] dark:text-[#D1D8E0] leading-relaxed">
                      Ask me anything about <strong>{stageLabel}</strong>, scanning or deleting bills, shortcuts like <strong>r.oil</strong> / <strong>m.oil</strong>, or how totals update.
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold text-[#5B6472] dark:text-[#9CA7B5] px-0.5">
                        Try asking
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {starterPrompts.map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            onClick={() => void sendQuestion(prompt)}
                            className="px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-700/40 text-[11px] font-semibold text-left cursor-pointer transition-colors"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  messages.map((msg, i) => (
                    <div
                      key={i}
                      className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[86%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                          msg.role === 'user'
                            ? 'bg-gradient-to-br from-indigo-600 to-violet-600 text-white rounded-br-md'
                            : 'bg-[#F4F6F9] dark:bg-[#0D1218] text-[#111827] dark:text-[#F3F6FA] rounded-bl-md'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  ))
                )}

                {loading && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl rounded-bl-md bg-indigo-50/80 dark:bg-indigo-950/30 px-3 py-2 text-xs text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                      Thinking…
                    </div>
                  </div>
                )}

                {error && (
                  <div role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200/80 dark:border-rose-800/40 text-rose-800 dark:text-rose-200 px-3 py-2 text-[11px] font-semibold flex items-center justify-between gap-2">
                    <span className="min-w-0">{error}</span>
                    {lastFailedQuestion && (
                      <button
                        type="button"
                        onClick={() => void sendQuestion(lastFailedQuestion, true)}
                        className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Retry
                      </button>
                    )}
                  </div>
                )}
                <div ref={scrollEndRef} />
              </div>

              {/* Input bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendQuestion(input);
                }}
                className="p-2.5 border-t border-[#111827]/8 dark:border-white/10 bg-white dark:bg-[#151C25] flex items-center gap-2 shrink-0"
              >
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={`Ask about ${stageLabel}…`}
                  maxLength={500}
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#F4F6F9] dark:bg-[#0D1218] text-xs text-[#111827] dark:text-[#F3F6FA] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                <button
                  type="submit"
                  disabled={!input.trim() || loading}
                  aria-label="Send question"
                  className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white flex items-center justify-center disabled:opacity-45 cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
              <div className="rounded-2xl bg-emerald-50/75 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-800/40 p-3 space-y-1.5">
                <p className="text-xs font-extrabold text-emerald-900 dark:text-emerald-200">
                  {currentTips.title}
                </p>
                <ul className="space-y-1 text-[11px] text-emerald-950/90 dark:text-emerald-100/90 list-disc pl-4">
                  {currentTips.tips.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>

              <div className="rounded-2xl bg-[#F4F6F9] dark:bg-[#0D1218] p-3 space-y-2">
                <p className="text-xs font-extrabold text-[#111827] dark:text-[#F3F6FA]">
                  Auto-expanded shortcuts
                </p>
                <div className="divide-y divide-[#111827]/6 dark:divide-white/8 text-[11px]">
                  {SHORTHAND_CHEAT_SHEET.map(([shortForm, fullForm]) => (
                    <div key={shortForm} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-[#5B6472] dark:text-[#9CA7B5]">{shortForm}</span>
                      <span className="font-bold text-[#111827] dark:text-[#F3F6FA]">{fullForm}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
};
