import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  PlayCircle, Building2, Clock, Lock, User, Edit, Trash2, GraduationCap, AlertCircle, Zap, Download, GitCompare, ChevronDown, ArrowLeft, Shuffle, Check, RotateCcw, FilePlus2,
} from 'lucide-react';
import api from '../api/client';
import type { Test, Question, PendingQuestion } from '../types';
import LoadingSpinner from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
import { canDeleteTest, canEditTest } from '../lib/permissions';
import { usePageTitle } from '../hooks/usePageTitle';
import StartPanel, { type StartMode } from '../components/StartPanel';
import ExamThemeSwitch from '../examThemes/ExamThemeSwitch';
import { useExamTheme } from '../examThemes/registry';
import Modal from '../components/Modal';
import Toast from '../components/Toast';
import { downloadTestBank } from '../lib/exportTest';
import type { TestProgressSummary } from '../types';
import { testTypeLabel } from '../lib/questionTypes';
import ExamCountPicker, { EXAM_MIN, loadExamPick, saveExamPick, resolveExamCount, plural, type ExamPick } from '../components/ExamCountPicker';
import { fetchMistakes, mistakesUrl, MISTAKES_LIMIT } from '../lib/mistakes';
import { type QuestionStat, isLearned, isNew } from '../lib/sprintPick';

/** How well a question is known; the list goes from the ones to repeat to the learned ones. */
type Known = 'mistake' | 'new' | 'answered' | 'learned';
const KNOWN_ORDER: Known[] = ['mistake', 'new', 'answered', 'learned'];

function knownState(stat: QuestionStat | undefined): Known {
  if (!stat || isNew(stat)) return 'new';
  if (stat.last_correct === 0) return 'mistake';
  return isLearned(stat) ? 'learned' : 'answered';
}

const KNOWN_LABEL: Record<Known, { text: string; cls: string } | null> = {
  mistake: { text: 'Ошибка', cls: 'text-atlas-danger' },
  new: { text: 'Новый', cls: 'text-atlas-accent' },
  answered: null,
  learned: { text: 'Выучен', cls: 'text-atlas-success' },
};

const PREVIEW_COUNT = 5;

const SHUFFLE_KEY = 'shuffleQuestions';

function formatDate(s: string) {
  return new Date(s).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function TestDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [test, setTest] = useState<Test | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [pending, setPending] = useState<PendingQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deleteModal, setDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const [questionStats, setQuestionStats] = useState<Record<number, QuestionStat>>({});
  const [showAll, setShowAll] = useState(false);
  const [mistakeCount, setMistakeCount] = useState(0);
  usePageTitle(test?.title);
  const [progress, setProgress] = useState<TestProgressSummary | null>(null);
  const [shuffleQuestions, setShuffleQuestions] = useState(() => localStorage.getItem(SHUFFLE_KEY) !== '0');

  const { theme: examTheme, setTheme: setExamTheme } = useExamTheme();
  const [examPick, setExamPick] = useState<ExamPick>(loadExamPick);

  const changeExamPick = (pick: ExamPick) => {
    setExamPick(pick);
    saveExamPick(pick);
  };

  const toggleShuffle = (value: boolean) => {
    setShuffleQuestions(value);
    localStorage.setItem(SHUFFLE_KEY, value ? '1' : '0');
  };

  useEffect(() => {
    const fetchData = async () => {
      try {
        const { data } = await api.get(`/tests/${id}`);
        setTest(data.test);
        setQuestions(data.questions);

        if (canEditTest(data.test, user)) {
          try {
            const p = await api.get(`/tests/${id}/pending`);
            setPending(p.data.pending);
          } catch { /* no pending */ }
        }

        if (user) {
          try {
            const s = await api.get(`/tests/${id}/question-stats`);
            setQuestionStats(s.data.stats || {});
          } catch { /* stats unavailable */ }
          try {
            setMistakeCount((await fetchMistakes(id!)).length);
          } catch { /* no history */ }
          try {
            const p = await api.get(`/tests/${id}/progress`);
            setProgress(p.data.progress);
          } catch { /* no saved attempt */ }
        }
      } catch (err: any) {
        setError(err.response?.data?.error || 'Тест не найден');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [id, user]);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await api.delete(`/tests/${id}`);
      navigate('/');
    } catch (err: any) {
      setError(err.response?.data?.error || 'Ошибка удаления');
      setDeleting(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    setExportFailed(false);
    try {
      await downloadTestBank(id!);
    } catch {
      setExportFailed(true);
    } finally {
      setExporting(false);
    }
  };

  if (loading) return <LoadingSpinner label="Загрузка теста..." />;
  if (error) return (
    <div className="max-w-2xl mx-auto px-4 py-16 text-center">
      <AlertCircle size={40} className="mx-auto text-atlas-danger mb-4" />
      <p className="text-atlas-danger text-lg">{error}</p>
      <Link to="/" className="btn-secondary mt-4">На главную</Link>
    </div>
  );
  if (!test) return null;

  const canEdit = canEditTest(test, user);
  const canDelete = canDeleteTest(test, user);
  const canTake = questions.length > 0;
  const hasSprint = questions.length >= 30;
  const hasExam = questions.length >= EXAM_MIN;
  const examCount = resolveExamCount(examPick, questions.length);
  const hasStats = !!user && Object.keys(questionStats).length > 0;
  const isPrivate = test.access_type === 'private';

  const countOf = (n: number) => `${n} ${plural(n, 'вопрос', 'вопроса', 'вопросов')}`;
  const mistakes = Math.min(mistakeCount, MISTAKES_LIMIT);
  const modes: StartMode[] = [
    ...(hasSprint ? [{
      key: 'sprint',
      to: `/tests/${id}/take?mode=sprint`,
      title: 'Быстрый тест',
      name: 'Быстрый',
      note: countOf(30),
      desc: hasStats ? '30 вопросов: до 15 с ошибками, остальные новые или давно не попадались.' : '30 случайных вопросов.',
      cta: 'Начать быстрый тест',
      icon: <Zap size={15} />,
    }] : []),
    {
      key: 'normal',
      to: `/tests/${id}/take?mode=normal${shuffleQuestions ? '' : '&shuffle=0'}`,
      title: 'Полный тест',
      name: 'Полный',
      note: countOf(questions.length),
      desc: `${countOf(questions.length)}. Ответ проверяется сразу, можно спросить ИИ.`,
      cta: 'Начать полный тест',
      icon: <PlayCircle size={15} />,
      settings: <ShuffleToggle checked={shuffleQuestions} onChange={toggleShuffle} />,
    },
    ...(hasExam ? [{
      key: 'exam',
      to: `/tests/${id}/take?mode=exam&count=${examCount}`,
      title: 'Экзамен',
      name: 'Экзамен',
      note: countOf(examCount),
      desc: 'Без подсказок, результат в конце.',
      cta: 'Начать экзамен',
      icon: <GraduationCap size={15} />,
      settings: (
        <>
          <ExamCountPicker total={questions.length} pick={examPick} onChange={changeExamPick} />
          {/* Exam designs are still an experiment, as in the exam itself. */}
          <ExamThemeSwitch value={examTheme.id} onChange={setExamTheme} />
        </>
      ),
    }] : []),
    ...(mistakeCount > 0 ? [{
      key: 'mistakes',
      to: mistakesUrl(id!),
      title: 'Частые ошибки',
      name: 'Ошибки',
      note: countOf(mistakes),
      desc: `${countOf(mistakes)}, где вы ошибались. Три верных ответа подряд, и вопрос уходит из списка.`,
      cta: 'Повторить ошибки',
      icon: <RotateCcw size={15} />,
    }] : []),
  ];

  const sorted = hasStats
    ? [...questions].sort((a, b) =>
        KNOWN_ORDER.indexOf(knownState(questionStats[a.id])) - KNOWN_ORDER.indexOf(knownState(questionStats[b.id])))
    : questions;

  const actions = (
    <div className="card p-4">
      <div className="eyebrow mb-2">Действия</div>
      <div className="flex flex-col">
        {canTake && (
          <button type="button" onClick={handleExport} disabled={exporting} className="btn-ghost justify-start w-full min-h-[44px]">
            <Download size={16} /> Скачать базу
          </button>
        )}
        {user && test.question_count > 0 && (
          <Link to={`/compare?test=${id}`} className="btn-ghost justify-start w-full min-h-[44px]">
            <GitCompare size={16} /> Сравнить
          </Link>
        )}
        {canEdit && (
          <>
            <Link to={`/tests/${id}/edit`} className="btn-ghost justify-start w-full min-h-[44px]">
              <Edit size={16} /> Редактировать
            </Link>
            <Link to={`/tests/${id}/append`} className="btn-ghost justify-start w-full min-h-[44px]">
              <FilePlus2 size={16} /> Дополнить из файла
            </Link>
          </>
        )}
        {canDelete && (
          <button onClick={() => setDeleteModal(true)} className="btn-ghost justify-start w-full min-h-[44px] text-atlas-danger hover:text-atlas-danger">
            <Trash2 size={16} /> Удалить
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="screen-in container-atlas pt-9 pb-14">
      {exportFailed && (
        <Toast
          tone="error"
          text="Не удалось скачать базу."
          action={{ label: 'Повторить', onClick: handleExport }}
          onClose={() => setExportFailed(false)}
        />
      )}
      <Link to="/" className="btn-ghost btn-sm pl-0 mb-[18px]">
        <ArrowLeft size={14} /> Каталог
      </Link>

      <div className="grid gap-x-10 gap-y-7 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr]">
        <div>
          {isPrivate && (
            <div className="mb-3"><span className="chip"><Lock size={10} /> По ссылке</span></div>
          )}
          <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0 mb-3.5 max-w-[720px]">{test.title}</h1>

          <div className="flex items-center gap-3 flex-wrap text-[13px] text-atlas-ink-3">
            {test.university && (
              <span className="inline-flex items-center gap-1.5"><Building2 size={13} /> {test.university}</span>
            )}
            <span className="inline-flex items-center gap-1.5"><User size={13} /> {test.author_name}</span>
            <span className="inline-flex items-center gap-1.5"><Clock size={13} /> {formatDate(test.created_at)}</span>
          </div>

          <p className="mt-2 mb-0 text-[14px] text-atlas-ink-2">
            {questions.length} {plural(questions.length, 'вопрос', 'вопроса', 'вопросов')}, {testTypeLabel(test.question_type)}
          </p>
        </div>

        {/* Phone: right under the title. Desktop: its own column. */}
        <aside className="flex flex-col gap-3 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-[84px] self-start w-full">
          {canTake ? (
            <StartPanel testId={test.id} modes={modes} progress={user ? progress : null} />
          ) : (
            <p className="m-0 text-atlas-accent text-sm flex items-center gap-2">
              <AlertCircle size={16} />
              В тесте нет вопросов. Добавьте их в редакторе.
            </p>
          )}
          {actions}
        </aside>

        <div>
          {/* Pending questions review */}
          {pending.length > 0 && (
            <div className="mb-7 rounded-xl border border-atlas-accent-line bg-atlas-accent-soft p-4">
              <div className="flex items-center gap-2 mb-1.5">
                <AlertCircle size={16} className="text-atlas-accent" />
                <span className="font-medium text-atlas-ink">{pending.length} вопросов ожидают проверки</span>
              </div>
              <p className="text-[13px] text-atlas-ink-2 mb-3">
                ИИ не смог определить правильные ответы для этих вопросов. Перейдите в редактор, чтобы проверить их.
              </p>
              <Link to={`/tests/${id}/edit`} className="btn-primary btn-sm">
                <Edit size={13} /> Проверить вопросы
              </Link>
            </div>
          )}

          {/* Question list preview */}
          {questions.length > 0 && (
            <div>
              <div className="flex justify-between items-baseline gap-3 mb-3">
                <div className="eyebrow">Вопросы · {questions.length}</div>
                {hasStats && <span className="text-[13px] text-atlas-ink-2">Сначала то, где вы ошибались</span>}
              </div>
              <div className="card divide-y divide-atlas-border overflow-hidden">
                {(showAll ? sorted : sorted.slice(0, PREVIEW_COUNT)).map((q, i) => {
                  const known = hasStats ? KNOWN_LABEL[knownState(questionStats[q.id])] : null;
                  return (
                    <div key={q.id} className="flex gap-3 text-sm items-start px-4 py-3">
                      <span className="num-badge">{i + 1}</span>
                      <p className="text-atlas-ink-2 line-clamp-2 flex-1 pt-0.5">{q.text}</p>
                      {known && <span className={`shrink-0 pt-0.5 text-[12.5px] font-medium ${known.cls}`}>{known.text}</span>}
                    </div>
                  );
                })}
                {questions.length > PREVIEW_COUNT && (
                  <button
                    type="button"
                    onClick={() => setShowAll((v) => !v)}
                    aria-expanded={showAll}
                    className="w-full min-h-[48px] flex items-center justify-center gap-1.5 text-[14px] font-medium text-atlas-accent hover:bg-atlas-bg-elev transition-colors"
                  >
                    {showAll ? 'Свернуть' : `Показать все ${questions.length}`}
                    <ChevronDown size={15} className={showAll ? 'rotate-180' : ''} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

      </div>

      <Modal open={deleteModal} onClose={() => setDeleteModal(false)} title="Удалить тест">
        <p className="text-atlas-ink-2 mb-6">Вы уверены, что хотите удалить тест <strong className="text-atlas-ink">{test.title}</strong>? Это действие нельзя отменить.</p>
        <div className="flex gap-3">
          <button onClick={() => setDeleteModal(false)} className="btn-secondary flex-1 justify-center">Отмена</button>
          <button onClick={handleDelete} disabled={deleting} className="btn-danger flex-1 justify-center">
            {deleting ? 'Удаление...' : 'Удалить'}
          </button>
        </div>
      </Modal>
    </div>
  );
}

function ShuffleToggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2.5 min-h-[36px] cursor-pointer select-none text-[14px] text-atlas-ink-2 hover:text-atlas-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={`flex items-center justify-center w-[18px] h-[18px] rounded-[5px] border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-atlas-accent-line ${
          checked
            ? 'bg-atlas-accent border-atlas-accent text-atlas-accent-ink'
            : 'bg-atlas-surface border-atlas-border-strong text-transparent'
        }`}
      >
        <Check size={12} strokeWidth={3} />
      </span>
      <Shuffle size={13} className={checked ? 'text-atlas-accent' : 'text-atlas-ink-3'} />
      Перемешивать вопросы
    </label>
  );
}
