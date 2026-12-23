import {
  Ban, Building2, Eye, FileX2, FolderPen, Megaphone, Pencil, Plus, ShieldAlert, ShieldCheck, SkipForward, Trash2,
  Unlock, UserX, type LucideIcon,
} from 'lucide-react';

/** Keys match MOD_GROUPS in backend/src/services/modLog.js. */
export const MOD_GROUPS: { key: string; label: string }[] = [
  { key: '', label: 'Все' },
  { key: 'edits', label: 'Правки' },
  { key: 'deletes', label: 'Удаления' },
  { key: 'blocks', label: 'Блокировки' },
  { key: 'site', label: 'Сайт и папки' },
  { key: 'views', label: 'Просмотры' },
  { key: 'denied', label: 'Отказы' },
  { key: 'rights', label: 'Права' },
];

interface ModAction { label: string; Icon: LucideIcon; tone?: 'danger' | 'success' }

const MOD_ACTIONS: Record<string, ModAction> = {
  'test.update':       { label: 'Изменил тест', Icon: Pencil },
  'test.append':       { label: 'Дополнил тест', Icon: Plus },
  'test.delete':       { label: 'Удалил тест', Icon: Trash2, tone: 'danger' },
  'test.block':        { label: 'Заблокировал тест', Icon: Ban, tone: 'danger' },
  'test.unblock':      { label: 'Разблокировал тест', Icon: Unlock },
  'question.edit':     { label: 'Изменил вопрос', Icon: Pencil },
  'question.add':      { label: 'Добавил вопрос', Icon: Plus },
  'question.skip':     { label: 'Убрал вопрос из проверки', Icon: SkipForward },
  'question.delete':   { label: 'Удалил вопрос', Icon: Trash2, tone: 'danger' },
  'user.block':        { label: 'Заблокировал пользователя', Icon: Ban, tone: 'danger' },
  'user.unblock':      { label: 'Разблокировал пользователя', Icon: Unlock },
  'user.delete':       { label: 'Удалил пользователя', Icon: UserX, tone: 'danger' },
  'patch_note.add':    { label: 'Добавил патч-нот', Icon: Megaphone },
  'patch_note.edit':   { label: 'Изменил патч-нот', Icon: Megaphone },
  'patch_note.delete': { label: 'Удалил патч-нот', Icon: Trash2, tone: 'danger' },
  'university.add':    { label: 'Добавил вуз', Icon: Building2 },
  'university.delete': { label: 'Удалил вуз', Icon: Trash2, tone: 'danger' },
  'folder.rename':     { label: 'Переименовал папку', Icon: FolderPen },
  view:                { label: 'Открыл раздел', Icon: Eye },
  denied:              { label: 'Получил отказ', Icon: ShieldAlert, tone: 'danger' },
  rights:              { label: 'Изменил права', Icon: ShieldCheck, tone: 'success' },
};

export const modAction = (key: string): ModAction => MOD_ACTIONS[key] || { label: key, Icon: FileX2 };

/** Admin tabs; keys come from logView() in backend/src/routes/admin.js. */
export const SECTION_LABELS: Record<string, string> = {
  overview: 'Обзор', events: 'Журнал', users: 'Пользователи', tests: 'Тесты', universities: 'Вузы',
  'ai-logs': 'Логи ИИ', 'patch-notes': 'Патч-ноты',
};

export const FIELD_LABELS: Record<string, string> = {
  title: 'Название', university: 'Вуз', access_type: 'Доступ', type: 'Тип вопроса', text: 'Текст', options: 'Варианты',
  correct_answers: 'Правильный ответ', body: 'Текст', is_visible: 'Видимость', name: 'Название', username: 'Ник',
  email: 'Email', created_at: 'Создан', is_blocked: 'Заблокирован', published_at: 'Опубликован',
  author_name: 'Автор', results: 'Прохождений',
};

// First match wins
const ATTEMPTS: [RegExp, string][] = [
  [/^GET .*\/admin\/mod-log/, 'Открыть действия модераторов'],
  [/^POST .*\/admin\/mod-log/, 'Вернуть чужую правку'],
  [/^PUT .*\/admin\/tests\/\d+\/block/, 'Заблокировать или разблокировать тест'],
  [/^DELETE .*\/tests\/\d+$/, 'Удалить тест'],
  [/^PUT .*\/users\/\d+\/block/, 'Заблокировать или разблокировать пользователя'],
  [/^PUT .*\/users\/\d+\/permissions/, 'Изменить права'],
  [/^PUT .*\/users\/\d+$/, 'Изменить ник или email'],
  [/^DELETE .*\/users\/\d+$/, 'Удалить пользователя'],
  [/^(POST|PUT|DELETE) .*\/admin\/patch-notes/, 'Изменить патч-ноты'],
  [/^(POST|PUT|DELETE) .*\/admin\/universities/, 'Изменить список вузов'],
  [/^PUT .*\/tests\/\d+$/, 'Изменить тест'],
  [/^POST .*\/tests\/\d+\/questions$/, 'Добавить вопрос'],
  [/^PUT .*\/tests\/\d+\/questions\//, 'Изменить вопрос'],
  [/^DELETE .*\/tests\/\d+\/questions\//, 'Удалить вопрос'],
  [/\/tests\/\d+\/pending/, 'Проверить вопросы без ответа'],
  [/append|upload-jobs/, 'Дополнить тест'],
  [/^PATCH .*\/folders\//, 'Изменить чужую папку'],
];

/** What the person tried to do when they got a refusal. */
export function attemptLabel(method: string, path: string): string | null {
  const known = ATTEMPTS.find(([re]) => re.test(`${method} ${path}`));
  if (known) return known[1];
  const section = SECTION_LABELS[path.match(/\/admin\/([\w-]+)/)?.[1] ?? ''];
  return section ? `Открыть раздел «${section}»` : null;
}
