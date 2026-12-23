import { useEffect, useRef, useState } from 'react';
import {
  Play, RotateCw, RotateCcw, CheckCircle2, LogIn, UserPlus, ShieldAlert, MailCheck, Upload, FilePlus2, FileX2,
  Sparkles, MessageCircleQuestion, Languages, AlertTriangle, Star, StarOff, Folder, FolderOpen,
  Code2, Shield, ShieldCheck, Download, Pencil, Trash2, GitCompare, Plus, type LucideIcon,
} from 'lucide-react';

/* ── Formatting ─────────────────────────────────────────── */

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export const fmtNum = (n: number) => n.toLocaleString('ru-RU');

/** DB timestamps are UTC without a zone mark. */
export function parseUtc(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const fmtDateTime = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtFull = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeStyle: 'medium' });
const fmtDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });

export function fullTime(s: string | null | undefined) {
  const d = parseUtc(s);
  return d ? fmtFull.format(d) : '';
}

export function shortDate(s: string | null | undefined) {
  const d = parseUtc(s);
  return d ? fmtDate.format(d) : '—';
}

/** «только что», «5 мин назад», «вчера, 14:02», «3 дек., 14:02» */
export function relTime(s: string | null | undefined) {
  const d = parseUtc(s);
  if (!d) return '—';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 45) return 'только что';
  if (diff < 3600) return `${Math.round(diff / 60)} мин назад`;
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `сегодня, ${time}`;
  const y = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `вчера, ${time}`;
  return fmtDateTime.format(d);
}

export function fmtDuration(s: number) {
  if (!s) return '0 с';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return `${h} ч ${m} мин`;
  if (m) return `${m}:${String(sec).padStart(2, '0')}`;
  return `${sec} с`;
}

export const MODE_LABELS: Record<string, string> = {
  normal: 'Полный тест',
  sprint: 'Быстрый тест',
  exam: 'Экзамен',
  mistakes: 'Работа над ошибками',
};

/** Browser offset for the server: minutes to add to UTC. */
export const TZ = -new Date().getTimezoneOffset();

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    setWidth(Math.floor(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/* ── Event types ────────────────────────────────────────── */

export type EventGroup = 'tests' | 'auth' | 'content' | 'ai' | 'personal' | 'admin';

export const GROUPS: { key: EventGroup | 'all'; label: string }[] = [
  { key: 'all', label: 'Все' },
  { key: 'tests', label: 'Прохождения' },
  { key: 'auth', label: 'Входы' },
  { key: 'content', label: 'Тесты и файлы' },
  { key: 'ai', label: 'ИИ' },
  { key: 'personal', label: 'Избранное и папки' },
  { key: 'admin', label: 'Админ' },
];

/** Second filter level inside «ИИ»; keys match AI_KINDS on the server. */
export const AI_KINDS: { key: string; label: string }[] = [
  { key: '', label: 'Все обращения' },
  { key: 'ask', label: 'Вопросы' },
  { key: 'explain', label: 'Объяснения' },
  { key: 'translate', label: 'Переводы' },
  { key: 'error', label: 'Ошибки' },
];

interface ActionMeta { label: string; group: EventGroup; Icon: LucideIcon; tone?: 'danger' | 'success' }

export const ACTIONS: Record<string, ActionMeta> = {
  'test.start':          { label: 'Начал тест', group: 'tests', Icon: Play },
  'test.resume':         { label: 'Продолжил тест', group: 'tests', Icon: RotateCw },
  'test.finish':         { label: 'Завершил тест', group: 'tests', Icon: CheckCircle2, tone: 'success' },
  anon_take_test:        { label: 'Прошёл тест (аноним)', group: 'tests', Icon: CheckCircle2 },
  'test.export':         { label: 'Скачал базу', group: 'tests', Icon: Download },
  anon_export:           { label: 'Скачал базу (аноним)', group: 'tests', Icon: Download },
  register:              { label: 'Регистрация', group: 'auth', Icon: UserPlus, tone: 'success' },
  login:                 { label: 'Вход', group: 'auth', Icon: LogIn },
  login_failed:          { label: 'Неудачный вход', group: 'auth', Icon: ShieldAlert, tone: 'danger' },
  login_blocked:         { label: 'Вход заблокирован', group: 'auth', Icon: ShieldAlert, tone: 'danger' },
  email_verified:        { label: 'Подтвердил email', group: 'auth', Icon: MailCheck },
  create_test:           { label: 'Создал тест', group: 'content', Icon: FilePlus2 },
  'upload.start':        { label: 'Загружает файлы', group: 'content', Icon: Upload },
  upload_test:           { label: 'Создал тест из файлов', group: 'content', Icon: FilePlus2, tone: 'success' },
  'upload.error':        { label: 'Ошибка загрузки', group: 'content', Icon: FileX2, tone: 'danger' },
  append_test:           { label: 'Дополнил тест', group: 'content', Icon: Plus },
  'compare.run':         { label: 'Сравнил источники', group: 'content', Icon: GitCompare },
  'compare.error':       { label: 'Ошибка сравнения', group: 'content', Icon: FileX2, tone: 'danger' },
  compare_create_test:   { label: 'Создал тест из сравнения', group: 'content', Icon: FilePlus2 },
  'test.update':         { label: 'Изменил тест', group: 'content', Icon: Pencil },
  'test.delete':         { label: 'Удалил тест', group: 'content', Icon: Trash2, tone: 'danger' },
  'question.add':        { label: 'Добавил вопрос', group: 'content', Icon: Plus },
  'question.edit':       { label: 'Изменил вопрос', group: 'content', Icon: Pencil },
  'question.delete':     { label: 'Удалил вопрос', group: 'content', Icon: Trash2 },
  'explain.request':     { label: 'Объяснение ИИ', group: 'ai', Icon: Sparkles },
  anon_explain_ai:       { label: 'Объяснение ИИ (аноним)', group: 'ai', Icon: Sparkles },
  'question.ask':        { label: 'Вопрос ИИ', group: 'ai', Icon: MessageCircleQuestion },
  anon_question_ask:     { label: 'Вопрос ИИ (аноним)', group: 'ai', Icon: MessageCircleQuestion },
  'translate.request':   { label: 'Перевод', group: 'ai', Icon: Languages },
  anon_translate:        { label: 'Перевод (аноним)', group: 'ai', Icon: Languages },
  'ai.error':            { label: 'Ошибка ИИ', group: 'ai', Icon: AlertTriangle, tone: 'danger' },
  'favorite.add':        { label: 'В избранное', group: 'personal', Icon: Star },
  'favorite.remove':     { label: 'Убрал из избранного', group: 'personal', Icon: StarOff },
  'folder.create':       { label: 'Создал папку', group: 'personal', Icon: Folder },
  'folder.rename':       { label: 'Переименовал папку', group: 'personal', Icon: Pencil },
  'folder.public':       { label: 'Открыл папку всем', group: 'personal', Icon: FolderOpen },
  'folder.private':      { label: 'Сделал папку личной', group: 'personal', Icon: Folder },
  'practice.check':      { label: 'Проверил код', group: 'personal', Icon: Code2 },
  'practice.complete':   { label: 'Решил задачу', group: 'personal', Icon: Code2, tone: 'success' },
  admin_block_user:      { label: 'Блокировка пользователя', group: 'admin', Icon: Shield, tone: 'danger' },
  admin_delete_user:     { label: 'Удаление пользователя', group: 'admin', Icon: Shield, tone: 'danger' },
  admin_edit_user:       { label: 'Изменил данные пользователя', group: 'admin', Icon: Pencil },
  admin_set_permissions: { label: 'Изменил права', group: 'admin', Icon: ShieldCheck },
  admin_block_test:      { label: 'Блокировка теста', group: 'admin', Icon: Shield, tone: 'danger' },
  admin_add_university:  { label: 'Добавил университет', group: 'admin', Icon: Plus },
  admin_delete_university: { label: 'Удалил университет', group: 'admin', Icon: Trash2, tone: 'danger' },
  admin_restore:         { label: 'Вернул как было', group: 'admin', Icon: RotateCcw },
  admin_delete_test:     { label: 'Удаление теста', group: 'admin', Icon: Shield, tone: 'danger' },
};

export function actionMeta(action: string): ActionMeta {
  return ACTIONS[action] || { label: action, group: action.startsWith('admin_') ? 'admin' : 'content', Icon: Shield };
}

/* ── Small pieces ───────────────────────────────────────── */

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { key: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="seg" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key} role="tab" aria-selected={value === o.key}
          onClick={() => onChange(o.key)}
          className={`seg-btn ${value === o.key ? 'is-active' : ''}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
