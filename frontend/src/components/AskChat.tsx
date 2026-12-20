import { useEffect, useRef, useState } from 'react';
import { Loader2, MessageCircleQuestion, Send, Trash2 } from 'lucide-react';
import api from '../api/client';
import RichText from './RichText';

// Limits mirror backend/src/routes/ai.js.
export const CHAT_USER_LIMIT = 10;
export const CHAT_SAVE_FROM = 3;
export const CHAT_TTL_HOURS = 4;

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  error?: boolean; // shown in the chat, never sent to the model
}

export interface ChatState {
  messages: ChatMessage[];
  /** Kept on the server until this time (ISO), null while it is not kept. */
  expiresAt: string | null;
}

export const EMPTY_CHAT: ChatState = { messages: [], expiresAt: null };

interface Props {
  question: { id: number; text: string; options: string[]; correct_answers: number[] };
  chat: ChatState;
  onChange: (update: (prev: ChatState) => ChatState) => void;
  signedIn: boolean;
}

const timeFmt = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

// «Задайте вопрос по теме»: a small chat with the AI about one question.
// The panel keeps its size: the message list scrolls inside it.
export default function AskChat({ question, chat, onChange, signedIn }: Props) {
  const asked = chat.messages.filter((m) => m.role === 'user' && !m.error).length;
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const limitReached = asked >= CHAT_USER_LIMIT;
  const hasHistory = chat.messages.length > 0;

  // Follow the newest message.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [open, chat.messages.length, loading]);

  const send = async () => {
    const text = input.trim();
    if (!text || loading || limitReached) return;
    const history = chat.messages
      .filter((m) => !m.error)
      .map(({ role, content }) => ({ role, content }));
    setInput('');
    setLoading(true);
    onChange((c) => ({ ...c, messages: [...c.messages, { role: 'user', content: text }] }));
    try {
      const { data } = await api.post('/ai/ask', {
        question_id: question.id,
        text: question.text,
        options: question.options,
        correct_answers: question.correct_answers,
        user_question: text,
        history,
      });
      onChange((c) => ({
        messages: [...c.messages, { role: 'assistant', content: data.answer }],
        expiresAt: data.expires_at ?? c.expiresAt,
      }));
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      // The failed question does not count: mark it so it is not sent as context or counted.
      onChange((c) => {
        const messages = [...c.messages];
        const last = messages[messages.length - 1];
        if (last?.role === 'user' && last.content === text) messages[messages.length - 1] = { ...last, error: true };
        messages.push({ role: 'assistant', content: msg || 'Не удалось получить ответ. Попробуйте ещё раз.', error: true });
        return { ...c, messages };
      });
    } finally {
      setLoading(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  const clearHistory = async () => {
    setDeleting(true);
    try {
      if (signedIn && chat.expiresAt) await api.delete(`/ai/chats/${question.id}`);
      onChange(() => EMPTY_CHAT);
      setConfirmDelete(false);
    } catch {
      /* keep the chat; the user can try again */
    } finally {
      setDeleting(false);
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 text-sm text-atlas-ink-3 hover:text-atlas-accent-2 transition-colors"
      >
        <MessageCircleQuestion size={15} />
        {hasHistory ? 'Открыть чат' : 'Задать вопрос'}
        {hasHistory && (
          <span className="ask-chat-badge">{asked}</span>
        )}
      </button>
    );
  }

  const hint = limitReached
    ? `Лимит: ${CHAT_USER_LIMIT} вопросов в одном чате. Удалите историю, чтобы начать заново.`
    : chat.expiresAt
      ? `Чат сохранён до ${timeFmt.format(new Date(chat.expiresAt))}`
      : signedIn && asked > 0
        ? `С ${CHAT_SAVE_FROM}-го вопроса чат сохранится на ${CHAT_TTL_HOURS} часа`
        : null;

  return (
    <div className="ask-chat bg-atlas-bg-elev border border-atlas-border rounded-lg">
      <div className="flex items-center gap-1.5 px-3 pt-3 pb-2 text-xs font-semibold text-atlas-ink-2">
        <MessageCircleQuestion size={13} />
        <span className="flex-1">Задайте вопрос по теме</span>
        {hasHistory && (
          <>
            <span className="font-medium text-atlas-ink-3 tabular-nums" title="Вопросов в этом чате">
              {asked}/{CHAT_USER_LIMIT}
            </span>
            <button
              onClick={() => setConfirmDelete(true)}
              disabled={loading || deleting}
              title="Удалить историю чата"
              aria-label="Удалить историю чата"
              className="ml-1 rounded-md p-1 text-atlas-ink-3 hover:text-atlas-danger hover:bg-atlas-danger-soft transition-colors disabled:opacity-50"
            >
              <Trash2 size={13} />
            </button>
          </>
        )}
      </div>

      {confirmDelete && (
        <div className="mx-3 mb-2 flex flex-wrap items-center gap-2 rounded-md border border-atlas-border bg-atlas-surface px-2.5 py-2 text-xs text-atlas-ink-2">
          <span className="flex-1 min-w-[10rem]">Удалить историю этого чата?</span>
          <button onClick={clearHistory} disabled={deleting} className="btn-danger btn-sm">
            {deleting ? <Loader2 size={12} className="animate-spin" /> : 'Удалить'}
          </button>
          <button onClick={() => setConfirmDelete(false)} disabled={deleting} className="btn-ghost btn-sm">
            Отмена
          </button>
        </div>
      )}

      {(hasHistory || loading) && (
        <div ref={listRef} className="ask-chat-list px-3" aria-live="polite">
          {chat.messages.map((m, i) =>
            m.role === 'user' ? (
              <div key={i} className={`ask-chat-user ${m.error ? 'is-failed' : ''}`}>{m.content}</div>
            ) : (
              <div key={i} className={`ask-chat-ai ${m.error ? 'is-error' : ''}`}>
                {m.error
                  ? m.content
                  : <RichText text={m.content} className="text-sm text-atlas-ink-2 leading-relaxed" />}
              </div>
            )
          )}
          {loading && (
            <div className="ask-chat-ai ask-chat-typing">
              <Loader2 size={13} className="animate-spin" /> ИИ отвечает…
            </div>
          )}
        </div>
      )}

      <div className="px-3 pb-3 pt-2">
        <div className="flex gap-2">
          <input
            ref={inputRef}
            className="input flex-1 text-sm py-1.5"
            placeholder={limitReached ? 'Лимит вопросов исчерпан' : hasHistory ? 'Уточните или спросите ещё…' : 'Ваш вопрос...'}
            value={input}
            maxLength={1000}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
            disabled={loading || limitReached}
            autoFocus
          />
          <button
            onClick={send}
            disabled={loading || limitReached || !input.trim()}
            className="btn-primary btn-sm shrink-0"
            aria-label="Отправить"
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <><Send size={13} /><span className="hidden sm:inline">Отправить</span></>}
          </button>
        </div>
        {hint && (
          <p className={`mt-1.5 text-xs ${limitReached ? 'text-atlas-danger' : 'text-atlas-ink-3'}`}>{hint}</p>
        )}
      </div>
    </div>
  );
}
