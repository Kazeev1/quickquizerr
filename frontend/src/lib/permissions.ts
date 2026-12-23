import type { Test, User } from '../types';

export type Permission =
  | 'tests.block' | 'tests.edit' | 'tests.delete' | 'tests.private'
  | 'users.view' | 'users.block' | 'users.delete'
  | 'overview' | 'ai' | 'events' | 'universities' | 'patch_notes' | 'folders';

interface Item { key: Permission; label: string; note?: string; needs?: Permission }

/** What the admin can allow a person. The server keeps the same keys: backend/src/services/permissions.js */
export const PERMISSION_GROUPS: { title: string; items: Item[] }[] = [
  {
    title: 'Тесты',
    items: [
      { key: 'tests.block', label: 'Блокировать тесты' },
      { key: 'tests.edit', label: 'Редактировать тесты', note: 'Название, вуз, вопросы, ответы, дополнение из файла' },
      { key: 'tests.delete', label: 'Удалять тесты', note: 'Вместе с результатами, без восстановления' },
      { key: 'tests.private', label: 'Тесты «По ссылке»', note: 'Видеть их в списке. Права выше действуют и на них' },
    ],
  },
  {
    title: 'Пользователи',
    items: [
      { key: 'users.view', label: 'Видеть список', note: 'С email каждого' },
      { key: 'users.block', label: 'Блокировать', needs: 'users.view' },
      { key: 'users.delete', label: 'Удалять', note: 'Без восстановления, их тесты остаются', needs: 'users.view' },
    ],
  },
  {
    title: 'Разделы',
    items: [
      { key: 'overview', label: 'Обзор', note: 'Статистика сайта' },
      { key: 'ai', label: 'Расход и логи ИИ' },
      { key: 'events', label: 'Журнал', note: 'Действия всех людей, их email и IP' },
      { key: 'universities', label: 'Список вузов' },
      { key: 'patch_notes', label: 'Патч-ноты' },
      { key: 'folders', label: 'Переименовывать публичные папки' },
    ],
  },
];

const ITEMS = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title })));

/** For the event journal: «Пользователи: удалять» */
export function permissionName(key: string) {
  const item = ITEMS.find((i) => i.key === key);
  if (!item) return key;
  return item.group === 'Пользователи' ? `${item.group}: ${item.label.toLowerCase()}` : item.label;
}

/** Ticks or clears one right together with the ones that depend on it. */
export function togglePermission(list: Permission[], key: Permission): Permission[] {
  if (list.includes(key)) return list.filter((k) => k !== key && ITEMS.find((i) => i.key === k)?.needs !== key);
  const needs = ITEMS.find((i) => i.key === key)?.needs;
  return [...new Set([...list, ...(needs ? [needs] : []), key])];
}

type Someone = Pick<User, 'id' | 'role' | 'permissions'> | null | undefined;
type Owned = Pick<Test, 'author_id' | 'access_type'>;

export const can = (user: Someone, key: Permission) => user?.role === 'admin' || !!user?.permissions?.includes(key);

/** Has something to do in the admin panel. */
export const isStaff = (user: Someone) => user?.role === 'admin' || !!user?.permissions?.some((p) => p !== 'folders');

// Tests: the same rules as in backend/src/services/testAccess.js

const isOwnerOrAdmin = (test: Owned, user: Someone) =>
  !!user && (user.id === test.author_id || user.role === 'admin');

const allowed = (test: Owned, user: Someone, key: Permission) =>
  can(user, key) && (test.access_type === 'public' || can(user, 'tests.private'));

export const canEditTest = (test: Owned, user: Someone) => isOwnerOrAdmin(test, user) || allowed(test, user, 'tests.edit');
export const canDeleteTest = (test: Owned, user: Someone) => isOwnerOrAdmin(test, user) || allowed(test, user, 'tests.delete');
export const canChangeAccess = (test: Owned, user: Someone) =>
  isOwnerOrAdmin(test, user) || (can(user, 'tests.edit') && can(user, 'tests.private'));
