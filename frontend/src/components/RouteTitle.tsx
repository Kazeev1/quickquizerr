import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { SITE_TITLE } from '../hooks/usePageTitle';

const TITLES: [RegExp, string][] = [
  [/^\/login$/, 'Вход'],
  [/^\/register$/, 'Регистрация'],
  [/^\/verify-email$/, 'Подтверждение почты'],
  [/^\/create$/, 'Создание теста'],
  [/^\/compare(\/|$)/, 'Сравнение'],
  [/^\/progress$/, 'Прогресс'],
  [/^\/favorites$/, 'Избранное'],
  [/^\/practice(\/|$)/, 'Практика'],
  [/^\/admin$/, 'Админ-панель'],
  [/^\/tests\//, 'Тест'],
];

/**
 * Tab title of the section. Rendered before the page, so a page that knows a better name
 * (usePageTitle: the test, the task) replaces it.
 */
export default function RouteTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const title = TITLES.find(([re]) => re.test(pathname))?.[1];
    document.title = title ? `${title} — Atlas` : SITE_TITLE;
  }, [pathname]);
  return null;
}
