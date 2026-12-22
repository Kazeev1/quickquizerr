import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  FileQuestion, Building2, Clock, Lock, User, Edit, Trash2,
  PlayCircle, GraduationCap, AlertCircle, Zap, Download, GitCompare, ChevronDown, ArrowLeft, ArrowRight, ListChecks, Shuffle, Check,
  History, RotateCcw, FilePlus2,
} from 'lucide-react';
import api from '../api/client';
import type { Test, Question, PendingQuestion } from '../types';
import LoadingSpinner from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
import { usePageTitle } from '../hooks/usePageTitle';
import Modal from '../components/Modal';
import type { TestProgressSummary } from '../types';
import { MODE_LABEL, dropAttempt, progressPercent, resumeUrl, timeAgo } from '../lib/testProgress';
import ExamCountPicker, { EXAM_MIN, loadExamPick, saveExamPick, resolveExamCount, plural, type ExamPick } from '../components/ExamCountPicker';
import { fetchMistakes, mistakesUrl, MISTAKES_LIMIT } from '../lib/mistakes';

interface QuestionStat {
  correct_streak: number;
  wrong_streak: number;
  total_answers: number;
  last_correct: number | null;
}

/** How well a question is known; the list goes from the ones to repeat to the learned ones. */
type Known = 'mistake' | 'new' | 'answered' | 'learned';
const KNOWN_ORDER: Known[] = ['mistake', 'new', 'answered', 'learned'];

function knownState(stat: QuestionStat | undefined): Known {
  if (!stat || stat.total_answers === 0) return 'new';
  if (stat.last_correct === 0) return 'mistake';
  return stat.correct_streak >= 3 ? 'learned' : 'answered';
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
  const [questionStats, setQuestionStats] = useState<Record<number, QuestionStat>>({});
  const [showAll, setShowAll] = useState(false);
  const [mistakeCount, setMistakeCount] = useState(0);
  usePageTitle(test?.title);
  const [progress, setProgress] = useState<TestProgressSummary | null>(null);
  const [shuffleQuestions, setShuffleQuestions] = useState(() => localStorage.getItem(SHUFFLE_KEY) !== '0');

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

        if (user && (user.id === data.test.author_id || user.role === 'admin')) {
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

  if (loading) return <LoadingSpinner label="Загрузка теста..." />;
  if (error) return (
    <div className="max-w-2xl mx-auto px-4 py-16 text-center">
      <AlertCircle size={40} className="mx-auto text-atlas-danger mb-4" />
      <p className="text-atlas-danger text-lg">{error}</p>
      <Link to="/" className="btn-secondary mt-4">На главную</Link>
    </div>
  );
  if (!test) return null;

  const isOwner = user && (user.id === test.author_id || user.role === 'admin');
  const canTake = questions.length > 0;
  const hasSprint = questions.length >= 30;
  const hasExam = questions.length >= EXAM_MIN;
  const examCount = resolveExamCount(examPick, questions.length);
  const hasStats = !!user && Object.keys(questionStats).length > 0;
  const isPrivate = test.access_type === 'private';

  const canResume = !!progress && !!user;
  const questionsCount = (n: number) => `${n} ${plural(n, 'вопрос', 'вопроса', 'вопросов')}`;

  const modes: Mode[] = [
    ...(hasSprint ? [{
      key: 'sprint',
      to: `/tests/${id}/take?mode=sprint`,
      icon: <Zap size={18} />,
      title: 'Быстрый тест',
      desc: hasStats ? '30 вопросов. Чаще попадаются те, где вы ошибались.' : '30 случайных вопросов.',
    }] : []),
    {
      key: 'normal',
      to: `/tests/${id}/take?mode=normal${shuffleQuestions ? '' : '&shuffle=0'}`,
      icon: <PlayCircle size={18} />,
      title: 'Полный тест',
      desc: `${questionsCount(questions.length)}. Ответ проверяется сразу, можно спросить ИИ.`,
      extra: <ShuffleToggle checked={shuffleQuestions} onChange={toggleShuffle} />,
    },
    ...(hasExam ? [{
      key: 'exam',
      to: `/tests/${id}/take?mode=exam&count=${examCount}`,
      icon: <GraduationCap size={18} />,
      title: 'Экзамен',
      desc: 'Без подсказок, результат в конце.',
      extra: <ExamCountPicker total={questions.length} pick={examPick} onChange={changeExamPick} />,
    }] : []),
    ...(mistakeCount > 0 ? [{
      key: 'mistakes',
      to: mistakesUrl(id!),
      icon: <RotateCcw size={18} />,
      title: 'Частые ошибки',
      desc: `${questionsCount(Math.min(mistakeCount, MISTAKES_LIMIT))}, где вы ошибались. Три верных ответа подряд, и вопрос уходит из списка.`,
    }] : []),
  ];
  const main = modes[0];
  const listed = canResume ? modes : modes.slice(1);

  const sorted = hasStats
    ? [...questions].sort((a, b) =>
        KNOWN_ORDER.indexOf(knownState(questionStats[a.id])) - KNOWN_ORDER.indexOf(knownState(questionStats[b.id])))
    : questions;

  const actionsCard = (
    <div className="card p-4">
      <div className="eyebrow mb-3">Действия</div>
      <div className="flex flex-col gap-1">
        {canTake && (
          <a href={`/api/tests/${id}/export`} download className="btn-ghost btn-sm justify-start w-full">
            <Download size={13} /> Скачать базу
          </a>
        )}
        {user && test.question_count > 0 && (
          <Link to={`/compare?test=${id}`} className="btn-ghost btn-sm justify-start w-full">
            <GitCompare size={13} /> Сравнить
          </Link>
        )}
        {isOwner && (
          <>
            <Link to={`/tests/${id}/edit`} className="btn-ghost btn-sm justify-start w-full">
              <Edit size={13} /> Редактировать
            </Link>
            <Link to={`/tests/${id}/append`} className="btn-ghost btn-sm justify-start w-full">
              <FilePlus2 size={13} /> Дополнить из файла
            </Link>
            <button onClick={() => setDeleteModal(true)} className="btn-ghost btn-sm justify-start w-full text-atlas-danger hover:text-atlas-danger">
              <Trash2 size={13} /> Удалить
            </button>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="screen-in container-atlas pt-9 pb-14">
      <Link to="/" className="btn-ghost btn-sm pl-0 mb-[18px]">
        <ArrowLeft size={14} /> Каталог
      </Link>

      <div className="grid gap-7 lg:grid-cols-[1fr_320px]">
        {/* Main */}
        <div className="min-w-0">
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

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mt-7">
            <StatTile label="вопросов" value={String(questions.length)} icon={<FileQuestion size={13} />} accent />
            <StatTile label="тип ответа" value={test.question_type === 'multiple' ? 'Несколько' : 'Один'} icon={<ListChecks size={13} />} />
            {pending.length > 0 && <StatTile label="на проверке" value={String(pending.length)} icon={<AlertCircle size={13} />} />}
          </div>

          {canResume && canTake && (
            <ResumeBanner
              progress={progress!}
              testId={test.id}
              onDrop={() => {
                setProgress(null);
                dropAttempt(user!.id, test.id).catch(() => { /* ignore */ });
              }}
            />
          )}

          {/* Modes: one big start button, the rest as a short list. With an unfinished attempt
              the big button is «Продолжить» above, so every mode goes into the list. */}
          {canTake ? (
            <>
              {!canResume && (
                <div className="mt-7 card p-[18px] sm:p-5">
                  <Link to={main.to} className="btn-primary w-full sm:w-auto sm:min-w-[220px] h-[52px] justify-center text-[16px] font-semibold rounded-xl">
                    <PlayCircle size={18} /> Начать
                  </Link>
                  <p className="mt-3 mb-0 text-[14px] leading-relaxed text-atlas-ink-2">
                    <b className="font-medium text-atlas-ink">{main.title}.</b> {main.desc}
                  </p>
                  {main.extra && <div className="mt-3">{main.extra}</div>}
                </div>
              )}
              {listed.length > 0 && (
                <div className="mt-7">
                  <div className="eyebrow mb-3">{canResume ? 'Или начать заново' : 'Другие режимы'}</div>
                  <div className="card divide-y divide-atlas-border overflow-hidden">
                    {listed.map((m) => <ModeRow key={m.key} mode={m} />)}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="mt-7 text-atlas-accent text-sm flex items-center gap-2">
              <AlertCircle size={16} />
              В тесте нет вопросов. Добавьте их в редакторе.
            </p>
          )}

          {/* Pending questions review */}
          {pending.length > 0 && (
            <div className="mt-6 rounded-xl border border-atlas-accent-line bg-atlas-accent-soft p-4">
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

          {/* On phones the actions go above the long question list */}
          <div className="mt-9 lg:hidden">{actionsCard}</div>

          {/* Question list preview */}
          {questions.length > 0 && (
            <div className="mt-9">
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

        {/* Sidebar */}
        <aside className="flex flex-col gap-3 lg:sticky lg:top-[84px] self-start w-full">
          <div className="hidden lg:block">{actionsCard}</div>
        </aside>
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

function StatTile({ label, value, icon, accent }: { label: string; value: string; icon: React.ReactNode; accent?: boolean }) {
  return (
    <div className="card px-4 py-3.5">
      <div className="flex items-center gap-1.5 text-atlas-ink-3">{icon}<span className="font-mono text-[10.5px] uppercase tracking-[0.08em]">{label}</span></div>
      <div className={`metric text-[22px] mt-1.5 ${accent ? 'text-atlas-accent' : 'text-atlas-ink'}`}>{value}</div>
    </div>
  );
}

interface Mode {
  key: string; to: string; title: string; desc: string; icon: React.ReactNode; extra?: React.ReactNode;
}

function ModeRow({ mode: { to, title, desc, icon, extra } }: { mode: Mode }) {
  return (
    <div>
      <Link to={to} className="group flex items-center gap-3.5 px-4 py-3.5 min-h-[64px] hover:bg-atlas-bg-elev transition-colors">
        <span className="shrink-0 text-atlas-accent">{icon}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-medium text-atlas-ink">{title}</span>
          <span className="block mt-0.5 text-[13px] leading-snug text-atlas-ink-2">{desc}</span>
        </span>
        <ArrowRight size={16} className="shrink-0 text-atlas-ink-2 transition-transform group-hover:translate-x-0.5" />
      </Link>
      {extra && <div className="pl-[50px] pr-4 pb-3.5">{extra}</div>}
    </div>
  );
}

function ShuffleToggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2.5 cursor-pointer select-none text-[13px] text-atlas-ink-2 hover:text-atlas-ink">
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

function ResumeBanner({ progress, testId, onDrop }: { progress: TestProgressSummary; testId: number; onDrop: () => void }) {
  const pct = progressPercent(progress);
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="mt-7 rounded-xl border border-atlas-accent-line bg-atlas-accent-soft p-4 sm:p-[18px] resume-toast">
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 text-[15px] font-medium text-atlas-ink">
            <History size={15} className="text-atlas-accent" /> Вы не закончили тест
          </div>
          <div className="mt-1 text-[13px] text-atlas-ink-2">
            {MODE_LABEL[progress.mode]} · отвечено <span className="metric text-atlas-ink">{progress.answered}</span> из{' '}
            <span className="metric text-atlas-ink">{progress.total}</span> · {timeAgo(progress.updated_at)}
          </div>
          <div className="mt-3 h-1.5 rounded-full bg-atlas-surface-3 overflow-hidden" aria-hidden>
            <div className="h-full rounded-full bg-atlas-accent transition-[width] duration-700" style={{ width: `${Math.max(pct, 2)}%` }} />
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {confirming ? (
            <>
              <span className="text-[12.5px] text-atlas-ink-2 mr-1">Удалить ответы?</span>
              <button className="btn-danger btn-sm" onClick={onDrop}>Сбросить</button>
              <button className="btn-secondary btn-sm" onClick={() => setConfirming(false)}>Нет</button>
            </>
          ) : (
            <>
              <button className="btn-ghost btn-sm max-sm:min-h-[48px] text-atlas-ink-2" onClick={() => setConfirming(true)} title="Сбросить прогресс">
                <RotateCcw size={13} /> Сбросить
              </button>
              <Link to={resumeUrl(testId, progress.mode)} className="btn-primary btn-sm flex-1 sm:flex-none justify-center max-sm:min-h-[48px] max-sm:text-[14px]">
                Продолжить с вопроса {Math.min(progress.current + 1, progress.total)} <ArrowRight size={14} />
              </Link>
            </>
          )}
        </div>
      </div>
      <p className="mt-3 text-[12px] text-atlas-ink-3">
        Если начать тест заново, сохранённый прогресс заменится после первого ответа.
      </p>
    </div>
  );
}
