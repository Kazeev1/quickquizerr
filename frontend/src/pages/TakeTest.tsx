import { Suspense, useEffect, useState, useRef } from 'react';
import { useParams, useSearchParams, useNavigate, Link } from 'react-router-dom';
import {
  Clock, ChevronRight, AlertCircle, CheckCircle, XCircle,
  Lightbulb, Loader2, Languages, PencilLine, Check, X, CloudOff, History,
} from 'lucide-react';
import RichText from '../components/RichText';
import AskChat, { type ChatState, EMPTY_CHAT } from '../components/AskChat';
import { EXAM_DEFAULT, plural } from '../components/ExamCountPicker';
import api from '../api/client';
import { FEED_REFRESH_EVENT } from '../components/FinishTicker';
import type { Test, Question } from '../types';
import AcceptedAnswers from '../components/AcceptedAnswers';
import TypedReview from '../components/TypedReview';
import LoadingSpinner from '../components/LoadingSpinner';
import Modal from '../components/Modal';
import Toast from '../components/Toast';
import { usePageTitle } from '../hooks/usePageTitle';
import { useAuth } from '../contexts/AuthContext';
import { useExperimental } from '../contexts/ExperimentalContext';
import { useExamTheme } from '../examThemes/registry';
import ExamThemePicker from '../examThemes/ExamThemePicker';
import '../examThemes/picker.css';
import { wrongIdsFromResult, frequentMistakeIds } from '../lib/mistakes';
import {
  type SavedAttempt, type Verdict, loadAttempt, saveAttempt, saveAttemptOnExit, writeLocal, clearLocal,
  setAttemptSafe, consumeQuietResume,
} from '../lib/testProgress';

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function weightedSample<T>(items: T[], weights: number[], count: number): T[] {
  const result: T[] = [];
  const rem = [...items];
  const remW = [...weights];

  for (let i = 0; i < Math.min(count, items.length); i++) {
    const total = remW.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    let idx = 0;
    for (; idx < remW.length - 1; idx++) {
      r -= remW[idx];
      if (r <= 0) break;
    }
    result.push(rem[idx]);
    rem.splice(idx, 1);
    remW.splice(idx, 1);
  }

  return result;
}

function isAnswerCorrect(selected: number[], correct: number[]) {
  return selected.length === correct.length && selected.every((s) => correct.includes(s));
}

interface QuestionStat {
  correct_streak: number;
  wrong_streak: number;
  total_answers: number;
  last_correct: number;
}

type TranslationLang = 'RU' | 'KZ' | 'EN';

// Вопрос в прохождении: варианты перемешаны, order[i] — исходный индекс i-го показанного варианта.
// В письменном вопросе options — допустимые ответы, перемешивать нечего, order пустой.
type PlayQuestion = Question & { order: number[] };

function toPlay(q: Question, order: number[]): PlayQuestion {
  if (q.type === 'text') return { ...q, order: [] };
  return {
    ...q,
    options: order.map((i) => q.options[i]),
    correct_answers: q.correct_answers.map((ca) => order.indexOf(ca)),
    order,
  };
}

/** Проверка письменных ответов на сервере: по тексту, потом ИИ по смыслу. */
async function checkTyped(testId: string, items: { question_id: number; answer: string }[]): Promise<Verdict[]> {
  const { data } = await api.post(`/tests/${testId}/check-answers`, { answers: items });
  return data.results.map((r: Verdict) => ({ correct: r.correct, ...(r.unchecked ? { unchecked: true } : {}) }));
}

const MAX_TYPED = 300;

export default function TakeTest() {
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  // Дизайн экзамена (Стандарт / Platonus / …) — пока только с «Экспериментальными функциями».
  const { enabled: experimental } = useExperimental();
  const { theme: examTheme, setTheme: setExamTheme } = useExamTheme();
  const rawMode = params.get('mode');
  const mode = rawMode === 'exam' ? 'exam' : rawMode === 'sprint' ? 'sprint' : rawMode === 'mistakes' ? 'mistakes' : 'normal';
  // Работа над ошибками: ?from=<id результата> — только неверные из той попытки,
  // без from — вопросы, где пользователь ошибается чаще всего по всем попыткам.
  const fromResult = mode === 'mistakes' ? params.get('from') : null;
  // Только полный тест можно пройти по порядку; быстрый и экзамен всегда выбирают случайные вопросы.
  const keepOrder = mode === 'normal' && params.get('shuffle') === '0';
  // «Продолжить»: restore the saved attempt instead of starting a new one
  const resume = params.get('resume') === '1';
  // Экзамен: число вопросов из ?count= (по умолчанию 30), ограничивается размером теста.
  const examCountParam = Number(params.get('count'));
  const examCount = Number.isInteger(examCountParam) && examCountParam > 0 ? examCountParam : EXAM_DEFAULT;

  const [test, setTest] = useState<Test | null>(null);
  const [questions, setQuestions] = useState<PlayQuestion[]>([]);
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number[]>>({});
  // Письменные вопросы: введённый текст и результат проверки
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [verdicts, setVerdicts] = useState<Record<number, Verdict>>({});
  const [checking, setChecking] = useState<number | null>(null);
  const [checkError, setCheckError] = useState<Record<number, string>>({});
  const [confirmed, setConfirmed] = useState<Record<number, boolean>>({});
  const [explanations, setExplanations] = useState<Record<number, string>>({});
  const [loadingExplain, setLoadingExplain] = useState<Record<number, boolean>>({});
  const [translations, setTranslations] = useState<Record<number, Partial<Record<TranslationLang, string>>>>({});
  const [transLoading, setTransLoading] = useState<Record<number, TranslationLang | null>>({});
  const [activeLang, setActiveLang] = useState<Record<number, 'original' | TranslationLang>>({});
  // «Задайте вопрос по теме»: chats by question id (kept ones come from the server, see AskChat)
  const [chats, setChats] = useState<Record<number, ChatState>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const statsSent = useRef(false);
  usePageTitle(test?.title);
  // Правка правильного ответа прямо в тесте (автор теста или админ)
  const [editing, setEditing] = useState<{ idx: number; draft: number[]; accepted: string[] } | null>(null);
  const [savingAnswer, setSavingAnswer] = useState(false);
  const [editError, setEditError] = useState('');
  const startTime = useRef(Date.now());
  const [elapsed, setElapsed] = useState(0);
  // Saving the unfinished attempt
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [resumedAt, setResumedAt] = useState<number | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savePromise = useRef<Promise<unknown> | null>(null);
  const finished = useRef(false);
  const dirty = useRef(false);

  useEffect(() => {
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - startTime.current) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const fetchTest = async () => {
      try {
        const { data } = await api.get(`/tests/${id}`);
        setTest(data.test);

        if (resume && user) {
          const saved = await loadAttempt(user.id, id!);
          const restored = saved && saved.mode === mode ? restoreAttempt(saved, data.questions) : null;
          if (restored) {
            setQuestions(restored.questions);
            setAnswers(restored.answers);
            setTyped(restored.typed);
            setVerdicts(restored.verdicts);
            setConfirmed(restored.confirmed);
            setCurrent(restored.current);
            startTime.current = Date.now() - saved!.elapsed * 1000;
            setElapsed(saved!.elapsed);
            // After a quiet site update the person shouldn't notice anything, so no note.
            if (!consumeQuietResume()) setResumedAt(restored.current);
            setSaveState('saved');
            api.post(`/tests/${id}/start`, { mode, resume: true }).catch(() => { /* journal only */ });
            return;
          }
          // Nothing to resume (finished on another device or the test changed): start a new attempt.
        }

        let allQs: Question[] = keepOrder ? [...data.questions] : shuffle(data.questions);

        if (mode === 'sprint' && user) {
          try {
            const { data: statsData } = await api.get(`/tests/${id}/question-stats`);
            const stats: Record<number, QuestionStat> = statsData.stats;

            const weights = allQs.map((q) => {
              const s = stats[q.id];
              if (!s) return 15;
              if (s.total_answers > 0 && !s.last_correct) return 20;
              if (s.correct_streak >= 3) return Math.max(10 / 4, 0.5);
              return 10;
            });

            allQs = weightedSample(allQs, weights, 30);
          } catch {
            allQs = allQs.slice(0, 30);
          }
        } else if (mode === 'exam') {
          allQs = allQs.slice(0, examCount);
        } else if (mode === 'mistakes') {
          const ids = fromResult
            ? await wrongIdsFromResult(id!, fromResult)
            : await frequentMistakeIds(id!);
          const wanted = new Set(ids);
          allQs = allQs.filter((q) => wanted.has(q.id));
          if (allQs.length === 0) {
            setError(fromResult ? 'В этой попытке не было ошибок' : 'Пока нет вопросов с ошибками — пройдите тест хотя бы раз');
            return;
          }
        }

        const qs = allQs.map((q) => toPlay(q, shuffle(q.options.map((_, i) => i))));
        setQuestions(qs);

        try {
          await api.post(`/tests/${id}/start`, {
            mode,
            questions: qs.length,
            ...(mode === 'exam' ? { count: allQs.length } : {}),
            ...(mode === 'normal' ? { shuffle: !keepOrder } : {}),
          });
        } catch { /* ignore */ }
      } catch (err: any) {
        setError(err.response?.data?.error || 'Не удалось загрузить тест');
      } finally {
        setLoading(false);
      }
    };
    fetchTest();
  }, [id, mode, keepOrder, resume, examCount, fromResult]);

  // ---- Saving the attempt ------------------------------------------------------
  const snapshot = (): SavedAttempt => ({
    mode,
    keep_order: keepOrder,
    questions: questions.map((qq) => ({ id: qq.id, order: qq.order })),
    answers,
    typed,
    verdicts,
    confirmed,
    current,
    elapsed: Math.floor((Date.now() - startTime.current) / 1000),
  });
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const flushSave = () => {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    if (finished.current || !dirty.current) return;
    dirty.current = false;
    setSaveState('saving');
    const p = saveAttempt(id!, snapshotRef.current())
      .then(() => { if (!finished.current) setSaveState('saved'); })
      .catch(() => { dirty.current = true; setSaveState('error'); });
    savePromise.current = p;
  };

  const isAnswered = (i: number) =>
    questions[i]?.type === 'text' ? !!typed[i]?.trim() : (answers[i]?.length ?? 0) > 0;
  const isRight = (i: number) =>
    questions[i].type === 'text' ? !!verdicts[i]?.correct : isAnswerCorrect(answers[i] || [], questions[i].correct_answers);

  const hasAnything = Object.keys(answers).length > 0 || Object.values(typed).some((t) => t.trim());
  useEffect(() => {
    // Nothing is saved until the first answer, so opening a test by mistake keeps the old attempt.
    if (!user || questions.length === 0 || finished.current || !hasAnything) return;
    writeLocal(user.id, id!, snapshotRef.current());
    dirty.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flushSave, 800);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, typed, verdicts, confirmed, current, questions]);

  // Tell the quiet updater (AutoUpdate) when a reload would lose nothing. Declared after the save
  // effect above, so `dirty` already reflects the latest change when this runs.
  useEffect(() => {
    const fresh = !(answers[current]?.length) && !typed[current]?.trim() && !confirmed[current];
    setAttemptSafe(
      questions.length > 0 && !finished.current && !dirty.current &&
      saveState !== 'saving' && saveState !== 'error' &&
      editing === null && checking === null && !submitting && fresh
    );
  }, [answers, typed, confirmed, current, questions, saveState, editing, checking, submitting]);
  useEffect(() => () => setAttemptSafe(false), []);

  // Leaving the page (closing the tab, going home, phone locking): save right away.
  useEffect(() => {
    const onExit = () => {
      if (finished.current || !dirty.current || !user) return;
      const snap = snapshotRef.current();
      writeLocal(user.id, id!, snap);
      saveAttemptOnExit(id!, snap);
      dirty.current = false;
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') onExit(); };
    window.addEventListener('pagehide', onExit);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onExit);
      document.removeEventListener('visibilitychange', onVisibility);
      // Navigating inside the app unmounts the page
      if (saveTimer.current) clearTimeout(saveTimer.current);
      onExit();
    };
  }, [id, user]);

  // Chats about questions of this test that the server still keeps (3+ questions, 4 hours).
  useEffect(() => {
    if (!user || mode === 'exam' || !id) return;
    let cancelled = false;
    api.get('/ai/chats', { params: { test_id: id } })
      .then(({ data }) => {
        if (cancelled || !Array.isArray(data.chats)) return;
        setChats((prev) => {
          const next = { ...prev };
          for (const c of data.chats) {
            // A chat already going on this page wins over the stored copy.
            if (next[c.question_id]?.messages.length) continue;
            next[c.question_id] = { messages: c.messages, expiresAt: c.expires_at };
          }
          return next;
        });
      })
      .catch(() => { /* chats are optional */ });
    return () => { cancelled = true; };
  }, [id, user, mode]);

  useEffect(() => {
    if (resumedAt === null) return;
    const t = setTimeout(() => setResumedAt(null), 6000);
    return () => clearTimeout(t);
  }, [resumedAt]);

  const q = questions[current];
  const isMultiple = q?.type === 'multiple';
  const isText = q?.type === 'text';
  const selected = answers[current] || [];
  const isConfirmed = mode !== 'exam' ? !!confirmed[current] : false;

  const canEditAnswers = !!user && !!test && (user.role === 'admin' || user.id === test.author_id);
  const isEditing = editing !== null && editing.idx === current;

  const startEdit = () => {
    setEditError('');
    setEditing({ idx: current, draft: [...q.correct_answers], accepted: isText ? [...q.options] : [] });
  };

  const toggleDraft = (oi: number) => {
    setEditing((e) => {
      if (!e) return e;
      if (!isMultiple) return { ...e, draft: [oi] };
      return { ...e, draft: e.draft.includes(oi) ? e.draft.filter((x) => x !== oi) : [...e.draft, oi] };
    });
  };

  const editReady = !!editing &&
    (questions[editing.idx].type === 'text' ? editing.accepted.some((a) => a.trim()) : editing.draft.length > 0);

  const saveEdit = async () => {
    if (!editing || !editReady || savingAnswer) return;
    const question = questions[editing.idx];
    const text = question.type === 'text';
    const draft = [...editing.draft].sort((a, b) => a - b);
    const original = draft.map((i) => question.order[i]).sort((a, b) => a - b);
    setSavingAnswer(true);
    setEditError('');
    try {
      const { data } = await api.put(
        `/tests/${id}/questions/${question.id}`,
        text ? { options: editing.accepted } : { correct_answers: original },
      );
      const changes = text
        ? { options: data.question.options as string[], correct_answers: data.question.correct_answers as number[] }
        : { correct_answers: draft };
      setQuestions((qs) => qs.map((qq, i) => (i === editing.idx ? { ...qq, ...changes } : qq)));
      // Уже проверенный ответ сверяем с новым списком
      if (text && confirmed[editing.idx]) checkCurrent(editing.idx);
      // Старое объяснение ИИ опиралось на прежний ответ
      setExplanations((e) => { const n = { ...e }; delete n[editing.idx]; return n; });
      setTranslations((t) => { const n = { ...t }; delete n[editing.idx]; return n; });
      setActiveLang((a) => { const n = { ...a }; delete n[editing.idx]; return n; });
      setEditing(null);
    } catch (err: any) {
      setEditError(err.response?.data?.error || 'Не удалось сохранить');
    } finally {
      setSavingAnswer(false);
    }
  };

  /** Проверить письменный ответ; после проверки вопрос отвечен. При сбое текст остаётся в поле. */
  const checkCurrent = async (idx: number = current) => {
    const answer = typed[idx]?.trim();
    if (!answer || checking !== null) return;
    setChecking(idx);
    setCheckError((e) => ({ ...e, [idx]: '' }));
    try {
      const [verdict] = await checkTyped(id!, [{ question_id: questions[idx].id, answer }]);
      setVerdicts((v) => ({ ...v, [idx]: verdict }));
      setConfirmed((c) => ({ ...c, [idx]: true }));
    } catch (err: any) {
      setCheckError((e) => ({ ...e, [idx]: err.response?.data?.error || 'Не удалось проверить ответ. Попробуйте ещё раз.' }));
    } finally {
      setChecking(null);
    }
  };

  const onTypedKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    keyboardMode.current = true;
    if (mode !== 'exam') checkCurrent();
    else if (current < questions.length - 1) goNext();
  };

  // idx — вопрос, в котором выбирают вариант (по умолчанию текущий; другие — в виде «все вопросы» дизайнов экзамена).
  const toggle = (oi: number, idx: number = current) => {
    if (idx === current) {
      if (isEditing) { toggleDraft(oi); return; }
      if (isConfirmed) return;
    }
    setAnswers((a) => {
      const cur = a[idx] || [];
      if (questions[idx].type === 'multiple') {
        return { ...a, [idx]: cur.includes(oi) ? cur.filter((x) => x !== oi) : [...cur, oi] };
      }
      const next = { ...a, [idx]: [oi] };
      if (mode !== 'exam') {
        setConfirmed((c) => ({ ...c, [idx]: true }));
      }
      return next;
    });
  };

  const confirmMultiple = () => {
    if (selected.length === 0) return;
    setConfirmed((c) => ({ ...c, [current]: true }));
  };

  const goNext = () => setCurrent((c) => c + 1);

  // ---- Keyboard control (desktop): ↑/↓ move between options, Enter answers ----
  // Multiple choice: Enter toggles an option; ↓ past the last option reaches «Подтвердить ответ».
  // After the answer is confirmed, Enter / → go to the next question, ← goes back.
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const confirmRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const typedRef = useRef<HTMLInputElement | null>(null);
  const keyboardMode = useRef(false);

  const visible = (el: HTMLElement | null) => !!el && el.offsetParent !== null && !(el as HTMLButtonElement).disabled;

  /** Elements the arrows walk through, top to bottom. */
  const keyboardItems = (): HTMLElement[] => {
    const list: HTMLElement[] = [];
    if (visible(typedRef.current)) list.push(typedRef.current!);
    optionRefs.current.slice(0, q?.options.length ?? 0).forEach((el) => { if (visible(el)) list.push(el!); });
    const confirmBtn = confirmRefs.current.find((el) => visible(el));
    if (confirmBtn) list.push(confirmBtn);
    if (visible(nextRef.current)) list.push(nextRef.current!);
    return list;
  };

  const focusDefault = () => {
    const items = keyboardItems();
    if (items.length === 0) return;
    const sel = (answers[current] || [])[0];
    const preferred = !isConfirmed && sel !== undefined ? optionRefs.current[sel] : null;
    (preferred && items.includes(preferred) ? preferred : items[0]).focus();
  };

  const onKeyboard = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (!q || submitting) return;
    const target = e.target as HTMLElement | null;
    // Typing in the AI chat or any other field keeps its keys
    if (target && (target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'))) return;
    // An open dialog owns the keyboard
    if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;

    const items = keyboardItems();
    const active = document.activeElement as HTMLButtonElement | null;
    const idx = active ? items.indexOf(active) : -1;
    const canForward = mode === 'exam' || isConfirmed;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (items.length === 0) return;
      e.preventDefault();
      keyboardMode.current = true;
      if (idx === -1) { focusDefault(); return; }
      const step = e.key === 'ArrowDown' ? 1 : -1;
      items[Math.min(items.length - 1, Math.max(0, idx + step))].focus();
      return;
    }

    if (e.key === 'ArrowRight') {
      if (!canForward || current >= questions.length - 1) return;
      e.preventDefault();
      keyboardMode.current = true;
      goNext();
      return;
    }
    if (e.key === 'ArrowLeft') {
      if (current === 0) return;
      e.preventDefault();
      keyboardMode.current = true;
      setCurrent((c) => c - 1);
      return;
    }

    if (e.key === 'Enter') {
      const oi = active ? optionRefs.current.indexOf(active) : -1;
      if (oi !== -1 && oi < q.options.length) {
        e.preventDefault();
        keyboardMode.current = true;
        // Exam, single choice: Enter on the already chosen option moves on
        if (mode === 'exam' && !isMultiple && !isEditing && selected.includes(oi) && current < questions.length - 1) {
          goNext();
          return;
        }
        toggle(oi);
        return;
      }
      if (active && confirmRefs.current.includes(active)) {
        e.preventDefault();
        keyboardMode.current = true;
        confirmMultiple();
        return;
      }
      // Focus is on some other control: let it do its own thing
      if (active && active !== document.body && active.matches('button, a, [role="button"], summary')) return;
      // Nothing focused: Enter after the answer goes on (never finishes the test by itself)
      if (canForward && current < questions.length - 1) {
        e.preventDefault();
        keyboardMode.current = true;
        goNext();
      }
    }
  };

  const keyHandler = useRef(onKeyboard);
  keyHandler.current = onKeyboard;
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyHandler.current(e);
    const pointer = () => { keyboardMode.current = false; };
    window.addEventListener('keydown', listener);
    window.addEventListener('pointerdown', pointer);
    return () => {
      window.removeEventListener('keydown', listener);
      window.removeEventListener('pointerdown', pointer);
    };
  }, []);

  // Keep the keyboard flow going: after a new question or a confirmed answer, put focus where the next key is expected.
  useEffect(() => {
    if (!keyboardMode.current) return;
    const items = keyboardItems();
    const active = document.activeElement as HTMLButtonElement | null;
    if (active && items.includes(active)) return;
    focusDefault();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, isConfirmed, (answers[current] || []).length > 0]);

  // With a mouse and a keyboard a written question is ready for typing at once.
  // On phones the on-screen keyboard would cover the question.
  useEffect(() => {
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) typedRef.current?.focus({ preventScroll: true });
  }, [current, questions.length]);

  const fetchExplanation = async (idx: number) => {
    if (explanations[idx] || loadingExplain[idx]) return;
    const question = questions[idx];
    setLoadingExplain((l) => ({ ...l, [idx]: true }));
    try {
      const { data } = await api.post('/ai/explain', {
        type: question.type,
        text: question.text,
        options: question.options,
        correct_answers: question.correct_answers,
        test_id: Number(id), question_id: question.id,
      });
      setExplanations((e) => ({ ...e, [idx]: data.explanation }));
    } catch {
      setExplanations((e) => ({ ...e, [idx]: 'Не удалось получить объяснение. Попробуйте позже.' }));
    } finally {
      setLoadingExplain((l) => ({ ...l, [idx]: false }));
    }
  };

  const fetchTranslation = async (idx: number, lang: TranslationLang) => {
    const existing = translations[idx]?.[lang];
    if (existing) {
      setActiveLang((a) => ({ ...a, [idx]: lang }));
      return;
    }

    const currentLang = activeLang[idx] || 'original';
    const sourceText =
      currentLang !== 'original' && translations[idx]?.[currentLang as TranslationLang]
        ? translations[idx]![currentLang as TranslationLang]!
        : explanations[idx];

    setTransLoading((t) => ({ ...t, [idx]: lang }));
    try {
      const { data } = await api.post('/ai/translate', {
        text: sourceText, lang, test_id: Number(id), question_id: questions[idx]?.id,
      });
      setTranslations((t) => ({ ...t, [idx]: { ...(t[idx] || {}), [lang]: data.translated } }));
      setActiveLang((a) => ({ ...a, [idx]: lang }));
    } catch {
      setTranslations((t) => ({ ...t, [idx]: { ...(t[idx] || {}), [lang]: 'Не удалось выполнить перевод. Попробуйте позже.' } }));
      setActiveLang((a) => ({ ...a, [idx]: lang }));
    } finally {
      setTransLoading((t) => ({ ...t, [idx]: null }));
    }
  };

  const getDisplayedExplanation = (idx: number): string => {
    const lang = activeLang[idx] || 'original';
    if (lang === 'original') return explanations[idx] || '';
    return translations[idx]?.[lang as TranslationLang] || explanations[idx] || '';
  };

  const handleSubmit = async () => {
    setConfirmFinish(false);
    setSubmitFailed(false);
    setSubmitting(true);
    // A late progress save must not land after the result and bring the attempt back.
    finished.current = true;
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    if (savePromise.current) { try { await savePromise.current; } catch { /* ignore */ } }
    const timeTaken = Math.floor((Date.now() - startTime.current) / 1000);

    try {
      // Written answers that are not checked yet: all of them in the exam
      const toCheck = questions.map((_, i) => i).filter((i) => questions[i].type === 'text' && isAnswered(i) && !verdicts[i]);
      const checked = { ...verdicts };
      if (toCheck.length > 0) {
        const results = await checkTyped(id!, toCheck.map((i) => ({ question_id: questions[i].id, answer: typed[i].trim() })));
        toCheck.forEach((i, n) => { checked[i] = results[n]; });
      }
      const resultAnswers = questions.map((q, i) => {
        if (q.type === 'text') {
          return { question_id: q.id, selected: [], text: typed[i]?.trim() || '', ...(checked[i] ?? { correct: false }) };
        }
        const sel = answers[i] || [];
        return { question_id: q.id, selected: sel, correct: isAnswerCorrect(sel, q.correct_answers) };
      });
      const score = resultAnswers.filter((a) => a.correct).length;

      if (user) {
        const statsUpdates = resultAnswers
          .filter((_, i) => isAnswered(i))
          .map((a) => ({ question_id: a.question_id, is_correct: a.correct }));
        // Once per attempt: a retry after a failed save must not count the answers twice.
        if (statsUpdates.length > 0 && !statsSent.current) {
          try {
            await api.post(`/tests/${id}/question-stats/batch`, { updates: statsUpdates });
            statsSent.current = true;
          } catch { /* ignore */ }
        }
      }

      const { data } = await api.post(`/tests/${id}/results`, {
        score, total: questions.length, time_spent: timeTaken, answers: resultAnswers, mode,
      });
      if (user) clearLocal(user.id, id!);
      window.dispatchEvent(new Event(FEED_REFRESH_EVENT));
      navigate(`/tests/${id}/results/${data.id}`);
    } catch {
      finished.current = false;
      dirty.current = true;
      setSubmitting(false);
      setSubmitFailed(true);
    }
  };

  // The exam can be finished with questions left: ask first. Elsewhere the button appears after the answer.
  const unanswered = questions.filter((_, i) => !isAnswered(i)).length;
  const finish = () => {
    if (mode === 'exam' && unanswered > 0) setConfirmFinish(true);
    else handleSubmit();
  };
  const toFirstUnanswered = () => {
    setConfirmFinish(false);
    setCurrent(Math.max(0, questions.findIndex((_, i) => !isAnswered(i))));
  };
  const finishDialogs = (
    <>
      <Modal open={confirmFinish} onClose={() => setConfirmFinish(false)} title="Завершить тест?">
        <p className="text-[15px] text-atlas-ink-2 mt-0 mb-5">
          Без ответа <b className="font-semibold text-atlas-ink">{unanswered} {plural(unanswered, 'вопрос', 'вопроса', 'вопросов')}</b>. Они засчитаются как ошибки.
        </p>
        <div className="flex flex-col-reverse sm:flex-row gap-2.5">
          <button onClick={handleSubmit} className="btn-secondary flex-1 justify-center min-h-[44px]">Завершить</button>
          <button onClick={toFirstUnanswered} autoFocus className="btn-primary flex-1 justify-center min-h-[44px]">Ответить на оставшиеся</button>
        </div>
      </Modal>
      {submitFailed && (
        <Toast
          tone="error"
          text="Не удалось сохранить. Ответы на месте, повторите."
          action={{ label: 'Повторить', onClick: handleSubmit }}
          onClose={() => setSubmitFailed(false)}
        />
      )}
    </>
  );

  const formatTime = (s: number) =>
    `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;

  if (loading) return <LoadingSpinner label="Загрузка теста..." />;
  if (error) return (
    <div className="max-w-2xl mx-auto px-4 py-16 text-center">
      <AlertCircle size={48} className="mx-auto text-atlas-danger mb-4" />
      <p className="text-atlas-danger">{error}</p>
      <Link to={`/tests/${id}`} className="btn-secondary mt-4">Назад</Link>
    </div>
  );
  if (!test || questions.length === 0) return (
    <div className="max-w-xl mx-auto px-4 py-16 text-center">
      <p className="text-atlas-ink-3">В тесте нет вопросов</p>
      <Link to={`/tests/${id}`} className="btn-secondary mt-4">Назад</Link>
    </div>
  );

  const progress = ((current + 1) / questions.length) * 100;
  const answeredCount = questions.length - unanswered;
  const currentIsCorrect = isConfirmed && isRight(current);
  const explanationText = getDisplayedExplanation(current);
  const currentActiveLang = activeLang[current] || 'original';
  const currentTransLoading = transLoading[current];
  const showConfirm = mode !== 'exam' && isMultiple && !isConfirmed && selected.length > 0;

  const themeChoice = mode === 'exam' && experimental;
  const ThemeView = themeChoice ? examTheme.view : null;
  if (ThemeView) {
    return (
      <Suspense fallback={<LoadingSpinner label="Загрузка теста..." />}>
        <ThemeView
          test={test}
          questions={questions}
          current={current}
          onGo={(i) => setCurrent(Math.max(0, Math.min(questions.length - 1, i)))}
          answers={answers}
          onAnswer={(idx, oi) => toggle(oi, idx)}
          typed={typed}
          onType={(idx, text) => setTyped((t) => ({ ...t, [idx]: text }))}
          elapsed={elapsed}
          onSubmit={finish}
          submitting={submitting}
          username={user?.username || ''}
          registerOption={(oi, el) => { optionRefs.current[oi] = el; }}
          saveIndicator={<SaveIndicator state={saveState} onRetry={flushSave} />}
          resumedAt={resumedAt}
          onDismissResumed={() => setResumedAt(null)}
          themePicker={<ExamThemePicker value={examTheme.id} onChange={setExamTheme} tone="light" />}
        />
        {finishDialogs}
      </Suspense>
    );
  }

  return (
    <div className="screen-in w-full max-w-[760px] mx-auto px-[18px] sm:px-8 py-6 sm:py-9">
      {/* Header */}
      <div className="flex items-end justify-between gap-4 mb-4">
        <div className="min-w-0">
          <div className="eyebrow mb-1.5">
            {mode === 'exam' ? 'Режим экзамена' : mode === 'sprint' ? 'Быстрый тест' : mode === 'mistakes' ? 'Работа над ошибками' : 'Обучение'} · {questions.length} вопросов
          </div>
          <h1 className="text-[20px] sm:text-[24px] leading-tight text-atlas-ink truncate">{test.title}</h1>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <div className="flex items-center gap-1.5">
            {themeChoice && <ExamThemePicker value={examTheme.id} onChange={setExamTheme} />}
            <div className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 border border-atlas-border bg-atlas-surface metric text-[13px] text-atlas-ink-2">
              <Clock size={13} className="text-atlas-accent" />
              {formatTime(elapsed)}
            </div>
          </div>
          <SaveIndicator state={saveState} onRetry={flushSave} />
        </div>
      </div>

      {resumedAt !== null && (
        <div className="resume-toast mb-4 flex items-center gap-2.5 rounded-lg border border-atlas-accent-line bg-atlas-accent-soft px-3.5 py-2.5 text-[13px] text-atlas-ink">
          <History size={15} className="text-atlas-accent shrink-0" />
          <span className="flex-1">
            Продолжаем с <b className="font-semibold">вопроса {resumedAt + 1}</b>. Ответы и время сохранены.
          </span>
          <button onClick={() => setResumedAt(null)} className="text-atlas-ink-3 hover:text-atlas-ink p-0.5" aria-label="Скрыть">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Progress bar */}
      <div className="h-[3px] bg-atlas-surface-3 rounded-full mb-6 overflow-hidden">
        <div className="h-full bg-atlas-accent rounded-full transition-all duration-300" style={{ width: `${progress}%` }} />
      </div>

      {/* Question card */}
      <div className={`card p-4 sm:p-6 mb-4 transition-colors duration-300 ${
        isConfirmed
          ? currentIsCorrect
            ? 'ring-2 ring-atlas-success'
            : 'ring-2 ring-atlas-danger'
          : ''
      }`}>
        <div className="mb-5">
          <div className="font-mono text-[11px] tracking-[0.1em] text-atlas-muted mb-2">
            ВОПРОС <span className="text-atlas-accent">{String(current + 1).padStart(2, '0')}</span> / {String(questions.length).padStart(2, '0')}
          </div>
          <p className="font-sans font-medium text-[17px] sm:text-[19px] leading-[1.5] text-atlas-ink">{q.text}</p>
        </div>

        <p className={`text-xs text-atlas-ink-3 mb-3 ${isText && (isConfirmed || isEditing) ? 'hidden' : ''}`}>
          {isText ? 'Впишите ответ' : isMultiple ? 'Выберите все правильные ответы' : 'Выберите один правильный ответ'}
        </p>

        {isText && (isEditing ? (
          <AcceptedAnswers
            value={editing!.accepted}
            onChange={(accepted) => setEditing((e) => e && { ...e, accepted })}
            disabled={savingAnswer}
          />
        ) : isConfirmed ? (
          <TypedReview
            typed={typed[current]}
            accepted={q.options}
            correct={currentIsCorrect}
            unchecked={verdicts[current]?.unchecked}
          />
        ) : (
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              ref={typedRef}
              className="input flex-1 h-12 text-[15px]"
              value={typed[current] || ''}
              onChange={(e) => { const v = e.target.value; setTyped((t) => ({ ...t, [current]: v })); }}
              onKeyDown={onTypedKey}
              readOnly={checking === current}
              maxLength={MAX_TYPED}
              placeholder="Ваш ответ"
              aria-label="Ваш ответ"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint={mode === 'exam' ? 'next' : 'send'}
            />
            {mode !== 'exam' && (
              <button
                onClick={() => checkCurrent()}
                disabled={!typed[current]?.trim() || checking !== null}
                className="btn-primary h-12 px-5 justify-center text-[15px]"
              >
                {checking === current ? <><Loader2 size={15} className="animate-spin" /> Проверяю…</> : 'Ответить'}
              </button>
            )}
          </div>
        ))}
        {isText && !isEditing && checkError[current] && (
          <div role="alert" className="alert-error mt-2">{checkError[current]}</div>
        )}

        <div className="space-y-2">
          {!isText && q.options.map((opt, oi) => {
            const isSel = selected.includes(oi);
            const isCorrectOpt = q.correct_answers.includes(oi);

            let optClass = 'border-atlas-border hover:border-atlas-accent-line hover:bg-atlas-bg-elev cursor-pointer';
            let icon = null;
            const isDraftOpt = isEditing && editing!.draft.includes(oi);

            if (isEditing) {
              optClass = isDraftOpt
                ? 'border-atlas-success bg-atlas-success-soft text-atlas-success cursor-pointer'
                : 'border-dashed border-atlas-border-strong text-atlas-ink-2 hover:border-atlas-success cursor-pointer';
            } else if (isConfirmed) {
              if (isCorrectOpt) {
                optClass = 'border-atlas-success bg-atlas-success-soft text-atlas-success cursor-default';
                icon = <CheckCircle size={16} className="text-atlas-success shrink-0" />;
              } else if (isSel && !isCorrectOpt) {
                optClass = 'border-atlas-danger bg-atlas-danger-soft text-atlas-danger cursor-default';
                icon = <XCircle size={16} className="text-atlas-danger shrink-0" />;
              } else {
                optClass = 'border-atlas-border text-atlas-ink-3 cursor-default';
              }
            } else if (isSel) {
              optClass = 'border-atlas-accent bg-atlas-accent-soft text-atlas-accent cursor-pointer';
            }

            return (
              <button
                key={oi}
                ref={(el) => { optionRefs.current[oi] = el; }}
                onClick={() => toggle(oi)}
                disabled={isConfirmed && !isEditing}
                className={`take-option w-full text-left px-4 py-3 rounded-lg border transition-colors text-sm flex items-center gap-3 ${optClass}`}
              >
                {isEditing && (
                  <span className={`inline-flex items-center justify-center w-4 h-4 rounded${isMultiple ? '' : '-full'} border-[1.5px] shrink-0 transition-colors ${
                    isDraftOpt ? 'border-atlas-success bg-atlas-success' : 'border-atlas-border-strong'
                  }`}>
                    {isDraftOpt && <Check size={10} strokeWidth={3} className="text-atlas-accent-ink" />}
                  </span>
                )}
                {!isEditing && !isConfirmed && (
                  <span className={`inline-flex items-center justify-center w-4 h-4 rounded${isMultiple ? '' : '-full'} border-[1.5px] shrink-0 transition-colors ${
                    isSel ? 'border-atlas-accent bg-atlas-accent' : 'border-atlas-border-strong'
                  }`}>
                    {isSel && <span className="w-1.5 h-1.5 bg-atlas-accent-ink rounded-full block" />}
                  </span>
                )}
                {!isEditing && isConfirmed && icon}
                <span className="flex-1">{opt}</span>
                {!isEditing && isConfirmed && isCorrectOpt && (
                  <span className="text-xs font-semibold text-atlas-success ml-auto shrink-0">Правильно</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Keyboard hint: only on devices with a mouse and a keyboard */}
        {!isConfirmed && !isEditing && !isText && (
          <div className="kbd-hint mt-2 items-center gap-1" aria-hidden="true">
            <kbd>↑</kbd><kbd>↓</kbd><kbd>Enter</kbd>
          </div>
        )}

        {/* Правка правильного ответа — только автору теста и админу */}
        {canEditAnswers && (
          isEditing ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
              <span className="text-atlas-ink-3">
                {isText ? 'Любой из этих ответов будет верным' : isMultiple ? 'Отметьте правильные варианты' : 'Выберите правильный вариант'}
              </span>
              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  onClick={saveEdit}
                  disabled={savingAnswer || !editReady}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium bg-atlas-success-soft text-atlas-success hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {savingAnswer ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                  Сохранить
                </button>
                <button
                  onClick={() => { setEditing(null); setEditError(''); }}
                  disabled={savingAnswer}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-atlas-ink-3 hover:text-atlas-ink-2 transition-colors"
                >
                  <X size={12} />
                  Отмена
                </button>
              </div>
              {editError && <span className="w-full text-atlas-danger">{editError}</span>}
            </div>
          ) : (
            <div className="mt-2.5 flex justify-end">
              <button
                onClick={startEdit}
                title="Изменить правильный ответ в тесте"
                className="inline-flex items-center gap-1 text-xs text-atlas-muted hover:text-atlas-accent transition-colors"
              >
                <PencilLine size={12} />
                Изменить ответ
              </button>
            </div>
          )
        )}

        {/* Chat with the AI about the question — available before confirmation, not in exam mode */}
        {mode !== 'exam' && (
          <div className="mt-4">
            <AskChat
              key={q.id}
              question={q}
              signedIn={!!user}
              chat={chats[q.id] || EMPTY_CHAT}
              onChange={(update) => setChats((c) => ({ ...c, [q.id]: update(c[q.id] || EMPTY_CHAT) }))}
            />
          </div>
        )}

        {/* Feedback banner (normal/sprint mode) */}
        {isConfirmed && (
          <div className={`mt-4 flex items-center gap-2 text-sm font-medium rounded-lg px-4 py-2.5 ${
            currentIsCorrect ? 'bg-atlas-success-soft text-atlas-success' : 'bg-atlas-danger-soft text-atlas-danger'
          }`}>
            {currentIsCorrect
              ? <><CheckCircle size={16} /> Верно! Отличная работа.</>
              : <><XCircle size={16} className="shrink-0" /> Неверно. Правильный ответ выделен зелёным.</>
            }
            {verdicts[current]?.unchecked && (
              <button
                onClick={() => checkCurrent()}
                disabled={checking !== null}
                className="ml-auto min-h-[36px] shrink-0 font-semibold hover:underline disabled:opacity-60"
              >
                {checking === current ? 'Проверяю…' : 'Проверить ещё раз'}
              </button>
            )}
          </div>
        )}

        {/* AI Explanation block (after confirming) */}
        {isConfirmed && (
          <div className="mt-3">
            {!explanations[current] ? (
              <button
                onClick={() => fetchExplanation(current)}
                disabled={loadingExplain[current]}
                className="flex items-center gap-2 text-sm text-atlas-accent hover:text-atlas-accent-2 font-medium transition-colors"
              >
                {loadingExplain[current]
                  ? <><Loader2 size={15} className="animate-spin" /> Генерирую объяснение...</>
                  : <><Lightbulb size={15} /> Объяснить ответ</>
                }
              </button>
            ) : (
              <div className="bg-atlas-bg-elev border border-atlas-border rounded-lg px-4 py-3 text-sm text-atlas-ink-2 leading-relaxed">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-1.5 font-semibold text-atlas-accent">
                    <Lightbulb size={14} /> Объяснение
                  </div>
                  {/* Translation buttons */}
                  <div className="flex items-center gap-1">
                    <Languages size={13} className="text-atlas-accent mr-0.5" />
                    {(['RU', 'KZ', 'EN'] as TranslationLang[]).map((lang) => (
                      <button
                        key={lang}
                        onClick={() => fetchTranslation(current, lang)}
                        disabled={!!currentTransLoading}
                        className={`text-xs px-2 py-0.5 rounded font-medium transition-colors ${
                          currentActiveLang === lang
                            ? 'bg-atlas-accent text-atlas-accent-ink'
                            : 'bg-atlas-accent-soft text-atlas-accent hover:bg-atlas-accent-soft'
                        }`}
                      >
                        {currentTransLoading === lang ? <Loader2 size={10} className="animate-spin inline" /> : lang}
                      </button>
                    ))}
                    {currentActiveLang !== 'original' && (
                      <button
                        onClick={() => setActiveLang((a) => ({ ...a, [current]: 'original' }))}
                        className="text-xs px-1.5 py-0.5 rounded text-atlas-ink-3 hover:text-atlas-ink-2 transition-colors"
                        title="Показать оригинал"
                      >
                        ↩
                      </button>
                    )}
                  </div>
                </div>
                <RichText text={explanationText} className="text-[14px] leading-[1.65]" />
              </div>
            )}
          </div>
        )}

        {/* Confirm button for multiple-choice (desktop: inside the card) */}
        {showConfirm && (
          <div className="mt-4 hidden sm:block">
            <button ref={(el) => { confirmRefs.current[0] = el; }} onClick={confirmMultiple} className="btn-primary btn-sm">
              Подтвердить ответ
            </button>
          </div>
        )}
      </div>

      {/* Mobile: confirm button sticks to the bottom of the screen, within thumb reach.
          Sticky (not fixed), so at the end of the page it returns to the flow and never covers the number grid. */}
      {showConfirm && (
        <div className="sm:hidden sticky bottom-0 z-20 -mx-[18px] px-[18px] pt-3 mb-3 pb-[calc(12px+env(safe-area-inset-bottom))] bg-gradient-to-t from-atlas-bg from-70% to-transparent">
          <button ref={(el) => { confirmRefs.current[1] = el; }} onClick={confirmMultiple} className="btn-primary w-full h-12 text-[15px] font-semibold rounded-xl">
            Подтвердить ответ
            {selected.length > 1 && <span className="opacity-70 font-medium"> · {selected.length}</span>}
          </button>
        </div>
      )}

      {/* Navigation */}
      <div className="flex items-center justify-between gap-3">
        <div>
          {current > 0 && (
            <button onClick={() => setCurrent((c) => c - 1)} className="btn-secondary btn-sm max-sm:min-h-[48px] max-sm:px-4 max-sm:text-[14px]">
              Назад
            </button>
          )}
        </div>

        <span className="metric text-xs text-atlas-ink-3 whitespace-nowrap">
          {mode !== 'exam'
            ? `${Object.keys(confirmed).length} / ${questions.length}`
            : <><span className="max-sm:hidden">Отвечено: </span>{answeredCount} / {questions.length}</>
          }
        </span>

        {current < questions.length - 1 ? (
          (mode === 'exam' || isConfirmed) ? (
            <button ref={nextRef} onClick={goNext} className="btn-primary btn-sm max-sm:min-h-[48px] max-sm:px-4 max-sm:text-[14px]">
              Следующий
              <ChevronRight size={16} />
            </button>
          ) : (
            <span className="text-xs text-atlas-ink-3 italic">{isText ? 'Впишите ответ' : 'Выберите ответ'}</span>
          )
        ) : (
          (mode === 'exam' || isConfirmed) ? (
            <button
              ref={nextRef}
              onClick={finish}
              disabled={submitting}
              className="btn-primary btn-sm max-sm:min-h-[48px] max-sm:px-4 max-sm:text-[14px]"
            >
              {submitting ? 'Сохранение...' : 'Завершить тест'}
            </button>
          ) : (
            <span className="text-xs text-atlas-ink-3 italic">{isText ? 'Впишите ответ' : 'Выберите ответ'}</span>
          )
        )}
      </div>

      {/* Dot navigation */}
      <div className="grid grid-cols-7 sm:flex sm:flex-wrap gap-1.5 mt-6 justify-center">
        {questions.map((_, i) => {
          const isCur = i === current;
          const conf = confirmed[i];
          const correct = conf && isRight(i);
          const wrong = conf && !correct;

          return (
            <button
              key={i}
              onClick={() => setCurrent(i)}
              title={conf ? (correct ? 'Верно' : 'Неверно') : ''}
              className={`h-11 sm:w-7 sm:h-7 rounded font-mono text-[13px] sm:text-[11px] font-medium transition-colors ${
                isCur
                  ? 'bg-atlas-accent text-atlas-accent-ink ring-2 ring-atlas-accent-line'
                  : correct
                  ? 'bg-atlas-success text-atlas-accent-ink'
                  : wrong
                  ? 'bg-atlas-danger text-atlas-accent-ink'
                  : isAnswered(i)
                  ? 'bg-atlas-accent-soft text-atlas-accent'
                  : 'bg-atlas-surface-2 text-atlas-ink-3 hover:bg-atlas-surface-3'
              }`}
            >
              {i + 1}
            </button>
          );
        })}
      </div>

      {finishDialogs}
    </div>
  );
}

function SaveIndicator({ state, onRetry }: { state: 'idle' | 'saving' | 'saved' | 'error'; onRetry: () => void }) {
  if (state === 'idle') return null;
  if (state === 'error') {
    return (
      <button onClick={onRetry} className="inline-flex items-center gap-1 text-[11px] text-atlas-danger hover:underline" title="Повторить сохранение">
        <CloudOff size={11} /> Не сохранено · повторить
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-atlas-ink-3" aria-live="polite">
      {state === 'saving'
        ? <><Loader2 size={11} className="animate-spin" /> Сохраняю…</>
        : <><Check size={11} className="text-atlas-success" /> Прогресс сохранён</>}
    </span>
  );
}

/**
 * Rebuilds the saved attempt from the test's current questions.
 * Questions deleted since then are dropped; a question whose options changed gets a new order
 * and loses its answer. Returns null if nothing usable is left.
 */
function restoreAttempt(saved: SavedAttempt, all: Question[]) {
  const byId = new Map(all.map((q) => [q.id, q]));
  const questions: PlayQuestion[] = [];
  const answers: Record<number, number[]> = {};
  const typed: Record<number, string> = {};
  const verdicts: Record<number, Verdict> = {};
  const confirmed: Record<number, boolean> = {};
  let current = 0;

  saved.questions.forEach((sq, oldIdx) => {
    const q = byId.get(sq.id);
    if (!q) return;
    if (q.type === 'text') {
      const idx = questions.length;
      questions.push(toPlay(q, []));
      if (saved.typed?.[oldIdx]) {
        typed[idx] = saved.typed[oldIdx];
        const verdict = saved.verdicts?.[oldIdx];
        if (verdict) verdicts[idx] = verdict;
        if (verdict && saved.confirmed[oldIdx]) confirmed[idx] = true;
      }
      if (oldIdx <= saved.current) current = idx;
      return;
    }
    const n = q.options.length;
    const valid = sq.order.length === n && new Set(sq.order).size === n && sq.order.every((i) => i >= 0 && i < n);
    const order = valid ? sq.order : shuffle(q.options.map((_, i) => i));
    const idx = questions.length;
    questions.push(toPlay(q, order));
    const ans = saved.answers[oldIdx];
    if (valid && ans && ans.every((a) => a >= 0 && a < n)) {
      answers[idx] = ans;
      if (saved.confirmed[oldIdx]) confirmed[idx] = true;
    }
    if (oldIdx <= saved.current) current = idx;
  });

  if (questions.length === 0) return null;
  return { questions, answers, typed, verdicts, confirmed, current };
}
