import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  FileQuestion, Building2, Clock, Lock, Globe, User, Edit, Trash2,
  PlayCircle, GraduationCap, AlertCircle, Zap, Download, TrendingUp, GitCompare, ArrowLeft, ArrowRight, ListChecks, Shuffle, Check,
  History, RotateCcw, FilePlus2,
} from 'lucide-react';
import api from '../api/client';
import type { Test, Question, PendingQuestion } from '../types';
import LoadingSpinner from '../components/LoadingSpinner';
import { useAuth } from '../contexts/AuthContext';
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

function calcWeight(stat: QuestionStat | undefined): number {
  if (!stat || stat.total_answers === 0) return 15;
  if (stat.last_correct === 0) return 20;
  if (stat.correct_streak >= 3) return 2.5;
  return 10;
}

function WeightBadge({ weight }: { weight: number }) {
  let cls = 'bg-atlas-surface-2 text-atlas-ink-2';
  let label = `${weight}`;
  if (weight === 20) { cls = 'bg-atlas-danger-soft text-atlas-danger'; label = '20'; }
  else if (weight === 15) { cls = 'bg-atlas-accent-soft text-atlas-accent'; label = '15'; }
  else if (weight === 2.5) { cls = 'bg-atlas-success-soft text-atlas-success'; label = '2.5'; }
  return (
    <span className={`inline-flex items-center gap-0.5 font-mono text-[11px] font-medium px-1.5 py-0.5 rounded shrink-0 ${cls}`} title="Вес вопроса (вероятность появления в быстром тесте)">
      <TrendingUp size={10} />
      {label}
    </span>
  );
}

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
  const [mistakeCount, setMistakeCount] = useState(0);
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
          <div className="flex items-center gap-2 mb-3">
            <span className={isPrivate ? 'chip' : 'chip-success'}>
              {isPrivate ? <><Lock size={10} /> По ссылке</> : <><Globe size={10} /> Публичный</>}
            </span>
          </div>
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

          {progress && canTake && user && (
            <ResumeBanner
              progress={progress}
              testId={test.id}
              onDrop={() => {
                setProgress(null);
                dropAttempt(user.id, test.id).catch(() => { /* ignore */ });
              }}
            />
          )}

          {/* Modes */}
          <div className="mt-9">
            <div className="eyebrow mb-3">{progress ? 'Или начать заново' : 'Режим прохождения'}</div>
            {canTake ? (
              <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {hasSprint && (
                  <ModeCard
                    to={`/tests/${id}/take?mode=sprint`}
                    primary
                    icon={<Zap size={13} />}
                    title="Быстрый тест"
                    desc="30 вопросов, подобранных по весу: чаще попадаются те, где вы ошибались."
                    cta="Начать быстрый тест"
                  />
                )}
                <ModeCard
                  to={`/tests/${id}/take?mode=normal${shuffleQuestions ? '' : '&shuffle=0'}`}
                  primary={!hasSprint}
                  icon={<PlayCircle size={13} />}
                  title="Полный тест"
                  desc={`Все ${questions.length} вопросов. Ответ проверяется сразу, можно спросить ИИ.`}
                  cta="Пройти полный тест"
                  extra={<ShuffleToggle checked={shuffleQuestions} onChange={toggleShuffle} />}
                />
                {hasExam && (
                  <ModeCard
                    to={`/tests/${id}/take?mode=exam&count=${examCount}`}
                    icon={<GraduationCap size={13} />}
                    title="Режим экзамена"
                    desc={examCount === questions.length
                      ? `Все ${questions.length} ${plural(questions.length, 'вопрос', 'вопроса', 'вопросов')} в случайном порядке, без подсказок. Результат в конце.`
                      : `${examCount} ${plural(examCount, 'случайный вопрос', 'случайных вопроса', 'случайных вопросов')} без подсказок. Результат в конце.`}
                    cta="Запустить экзамен"
                    extra={<ExamCountPicker total={questions.length} pick={examPick} onChange={changeExamPick} />}
                  />
                )}
                {mistakeCount > 0 && (
                  <ModeCard
                    to={mistakesUrl(id!)}
                    icon={<RotateCcw size={13} />}
                    title="Частые ошибки"
                    desc={mistakeCount > MISTAKES_LIMIT
                      ? `${MISTAKES_LIMIT} вопросов, где вы ошибаетесь чаще всего, по всем вашим попыткам.`
                      : `${mistakeCount} ${plural(mistakeCount, 'вопрос', 'вопроса', 'вопросов')}, где вы ошибались, по всем вашим попыткам. Трижды подряд верно — вопрос уходит из списка.`}
                    cta="Повторить ошибки"
                    badge={Math.min(mistakeCount, MISTAKES_LIMIT)}
                  />
                )}
              </div>
            ) : (
              <p className="text-atlas-accent text-sm flex items-center gap-2">
                <AlertCircle size={16} />
                В тесте нет вопросов. Добавьте их в редакторе.
              </p>
            )}
          </div>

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
              <div className="flex justify-between items-baseline mb-3">
                <div className="eyebrow">Вопросы · {questions.length}</div>
                {hasStats && (
                  <span className="text-xs text-atlas-ink-3 flex items-center gap-1">
                    <TrendingUp size={12} /> Сортировка по весу
                  </span>
                )}
              </div>
              <div className="card divide-y divide-atlas-border">
                {(hasStats
                  ? [...questions].sort((a, b) => calcWeight(questionStats[b.id]) - calcWeight(questionStats[a.id]))
                  : questions.slice(0, 5)
                ).map((q, i) => (
                  <div key={q.id} className="flex gap-3 text-sm items-start px-4 py-3">
                    <span className="num-badge">{i + 1}</span>
                    <p className="text-atlas-ink-2 line-clamp-2 flex-1 pt-0.5">{q.text}</p>
                    {hasStats && <WeightBadge weight={calcWeight(questionStats[q.id])} />}
                  </div>
                ))}
                {!hasStats && questions.length > 5 && (
                  <p className="text-[13px] text-atlas-ink-3 px-4 py-3">... и ещё {questions.length - 5} вопросов</p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar */}
        <aside className="flex flex-col gap-3 lg:sticky lg:top-[84px] self-start w-full">
          <div className="hidden lg:block">{actionsCard}</div>
          <div className="card p-4 text-[12.5px] text-atlas-ink-3 leading-relaxed">
            <div className="eyebrow mb-2">Как работает вес</div>
            В быстром тесте чаще попадаются вопросы, на которые вы ещё не отвечали или ответили неверно.
            Вопросы, на которые вы трижды подряд ответили верно, встречаются реже.
          </div>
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

function ModeCard({ to, title, desc, cta, icon, primary, extra, badge }: {
  to: string; title: string; desc: string; cta: string; icon: React.ReactNode; primary?: boolean; extra?: React.ReactNode; badge?: number;
}) {
  return (
    <div
      className={`flex flex-col rounded-xl border transition-colors ${
        primary
          ? 'border-atlas-accent-line bg-atlas-accent-soft hover:border-atlas-accent'
          : 'border-atlas-border bg-atlas-surface hover:border-atlas-border-strong hover:bg-atlas-bg-elev'
      }`}
    >
      <Link to={to} className="flex flex-col flex-1 p-[18px] group">
        <div className={`flex items-center gap-2 text-[15px] font-medium ${primary ? 'text-atlas-accent' : 'text-atlas-ink'}`}>
          {icon} {title}
          {badge != null && (
            <span className="ml-auto inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full font-mono text-[11px] font-semibold bg-atlas-danger-soft text-atlas-danger">
              {badge}
            </span>
          )}
        </div>
        <p className="text-[13px] text-atlas-ink-3 mt-1.5 mb-4 leading-relaxed">{desc}</p>
        <span className={`mt-auto inline-flex items-center gap-1.5 text-[12.5px] font-medium ${primary ? 'text-atlas-accent' : 'text-atlas-ink-2'}`}>
          {cta} <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
        </span>
      </Link>
      {extra && (
        <div className={`border-t px-[18px] py-2.5 ${primary ? 'border-atlas-accent-line' : 'border-atlas-border'}`}>
          {extra}
        </div>
      )}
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
              <button className="btn-ghost btn-sm text-atlas-ink-2" onClick={() => setConfirming(true)} title="Сбросить прогресс">
                <RotateCcw size={13} /> Сбросить
              </button>
              <Link to={resumeUrl(testId, progress.mode)} className="btn-primary btn-sm flex-1 sm:flex-none justify-center">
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
