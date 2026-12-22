# Архитектура

Читай, когда меняешь API, базу, ИИ, загрузку файлов, прохождение теста или деплой.

## Общая схема

```
Браузер (React SPA) ── /api ──> Express ──> SQLite (один файл)
                                  ├──> OpenAI (разбор файлов, объяснения, чат, перевод)
                                  └──> Resend (письма)
```

В продакшене один процесс на Railway: `backend/src/index.js` отвечает на `/api/*` и отдаёт `frontend/dist`. Сборка и запуск описаны в `railway.json`, проверка живости: `/api/health`. В разработке Vite на :5173 проксирует `/api` на :3001.

## Бэкенд (`backend/src/`)

| Путь | Что там |
|---|---|
| `index.js` | Middleware, лимиты запросов (по адресу посетителя, `trust proxy` для Railway), подключение маршрутов, раздача фронтенда, `/api/version` |
| `middleware/auth.js` | `authenticateToken`, `optionalAuth` (гость даёт `req.user = null`), `requireAdmin` |
| `db/init.js` | Схема, миграции, начальные данные |
| `routes/tests.js` | Каталог, тесты, вопросы, загрузка, экспорт, избранное, скрытие, прогресс попытки, результаты, частые ошибки |
| `routes/ai.js` | Объяснение, чат по вопросу, перевод |
| `routes/compare.js` | Сравнение файлов и тестов |
| `routes/folders.js` | Личные и публичные папки |
| `routes/practice.js` | «Практика»: задачи по PL/SQL |
| `routes/progress.js` | Данные страницы «Прогресс» |
| `routes/feed.js` | Лента завершённых тестов |
| `routes/admin.js` | Админка, в том числе список вузов и патч-ноты |
| `routes/auth.js`, `routes/patchNotes.js` | Вход и регистрация; «Что нового» |
| `services/` | Логика без HTTP: ИИ, файлы, фоновые задачи, статистика, Open Graph |
| `data/` | `patchNotes.json` и `practiceTasks.json`, попадают в базу при запуске |

### База

SQLite через `node:sqlite`, путь задаёт `DB_PATH`. Таблицы создаются через `CREATE TABLE IF NOT EXISTS`, новые колонки добавляются через `ALTER TABLE` в `try/catch`. Отдельной системы версий нет.

- Пользователи и активность: `users`, `user_activity`, `user_logs`.
- Тесты: `tests`, `questions`, `pending_questions`, `question_stats`, `test_results`.
- Личное: `test_progress` (одна незаконченная попытка на пользователя и тест), `test_favorites`, `test_hidden`, `test_folders`, `test_folder_items`, `test_folder_hidden`.
- ИИ: `ai_logs`, `ai_usage` (строка на каждый вызов OpenAI), `ai_chats`.
- Практика: `practice_tasks`, `practice_progress`, `practice_progress_archive`.
- Прочее: `universities`, `patch_notes`, `patch_note_seeds`.

`LOWER()` в SQLite не понимает кириллицу. Если регистр русских букв важен, сравнивай в JS (пример в `services/universities.js`).

### Начальные данные

- `patchNotes.json`: запись добавляется один раз по `key`. Правки и удаления из админки не откатываются.
- `practiceTasks.json`: задачи обновляются по `code` при каждом запуске. Повышение `rev` архивирует и сбрасывает прогресс пользователей по этой задаче, поэтому повышай его, только если изменилось само условие.
- `universities`: стартовые вузы записываются один раз, при создании таблицы.

### ИИ (`services/aiService.js`)

Две модели из переменных окружения:

- `OPENAI_MODEL_LUNA`: разбор файла, объяснения, чат, перевод.
- `OPENAI_MODEL_SOL`: только поиск правильных ответов там, где в файле они не отмечены.

Все вызовы идут через `complete(client, params, meter)`, где `meter` = `{ userId, testId, kind }`. Цены и подсчёт расхода лежат в `services/aiUsage.js`. Правила форматирования ответов: `FORMAT_RULES`, на фронтенде их рисует `components/RichText.tsx`.

### Загрузка файлов

1. `POST /api/tests/upload` (новый тест) или `POST /api/tests/:id/append-upload` (дополнить тест) создаёт фоновую задачу в `services/uploadJobs.js`.
2. `fileProcessor.js` достаёт текст, Luna выделяет вопросы, `questionDedupe.js` убирает повторы, Sol находит недостающие ответы.
3. Клиент опрашивает `GET /api/tests/upload-jobs/:jobId`.
4. При дополнении теста задача останавливается на `preview` и ждёт `POST …/confirm`. До подтверждения Sol не вызывается и ничего не сохраняется.

Задачи живут в памяти процесса: перезапуск сервера их теряет, а второй экземпляр сервера их не увидит.

## Фронтенд (`frontend/src/`)

| Путь | Что там |
|---|---|
| `App.tsx` | Все маршруты и провайдеры |
| `pages/` | Экраны; вкладки админки в `pages/admin/` |
| `components/` | Общие компоненты |
| `examThemes/` | Дизайны режима экзамена, список в `registry.ts` |
| `contexts/` | Вход, тема, экспериментальные функции |
| `api/client.ts` | Axios с токеном; при 401 очищает сессию и ведёт на `/login` |
| `lib/`, `hooks/` | Логика без разметки |
| `index.css` | Токены темы и общие классы |

### Прохождение теста

Логика в `pages/TakeTest.tsx`. Вопросы выбирает клиент по `?mode=`:

- `normal`: все вопросы, `?shuffle=0` сохраняет порядок.
- `sprint` (в интерфейсе «Быстрый тест»): 30 вопросов с весами, доступен от 30 вопросов.
- `exam`: `?count=N`, доступен от 5 вопросов.
- `mistakes`: неверные ответы одной попытки (`&from=<resultId>`) или частые ошибки.

Новый режим нужно добавить в `TEST_MODES` и `PROGRESS_MODES` (`routes/tests.js`), в тип `TestMode` и в `MODE_LABEL` (`lib/testProgress.ts`).

Незаконченная попытка сохраняется на сервере и локально в браузере (`lib/testProgress.ts`), продолжение открывается с `&resume=1`. Сохранение результата удаляет её.

### Папки

Тесты из публичной папки не показываются в общем списке каталога (`GET /api/tests?hide_foldered=1`), но находятся поиском, фильтром по вузу и в избранном. Каталог и «Скрытые» запрашивают `with_folders=1`: сервер ставит папки среди тестов в общем порядке и делит на страницы вместе с ними, порядок карточек приходит в `items`. Перетаскивание сделано на `@dnd-kit/core`.

### Обновление открытых вкладок

Сборка получает `BUILD_ID` (`vite.config.ts`). `components/AutoUpdate.tsx` сравнивает его с `/api/version` и тихо перезагружает вкладку в безопасный момент. Страница с несохранённой работой должна быть в списке `busy` функции `pageKind`, иначе ввод может пропасть.

`sw.js` кеширует только оболочку приложения и не трогает `/api`. Имя кеша содержит `BUILD_ID`, вручную его менять не нужно.

### Превью ссылок

`services/ogMeta.js` подставляет теги между `<!-- og:start -->` и `<!-- og:end -->` в `index.html`. Маркеры не удалять. В превью попадают только данные публичных тестов, без авторов и результатов.

## Переменные окружения

Имена без значений; пример в `backend/.env.example`.

- Сервер: `PORT`, `DB_PATH`, `FRONTEND_URL`, `PUBLIC_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
- ИИ: `OPENAI_API_KEY`, `OPENAI_MODEL_LUNA`, `OPENAI_MODEL_SOL`, `OPENAI_PRICE_LUNA`, `OPENAI_PRICE_SOL`, `OPENAI_PRICES`.
- Почта: `RESEND_API_KEY`, `EMAIL_FROM`.

## Как проверять локально

- Для сценариев с данными: настоящий бэкенд с `DB_PATH=/tmp/…` и Vite.
- Только для вёрстки: `vite preview` и Playwright с подменой `/api/**`. Токен должен выглядеть как JWT с полем `exp`, у пользователя должен быть `username`.
- Без ключа OpenAI: направь `OPENAI_BASE_URL` на маленький сервер-заглушку.
