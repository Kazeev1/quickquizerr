import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Check, X, ArrowLeft, ArrowRight, ChevronDown, CheckCircle2, XCircle, Clock,
  Trophy, Award, Target, BookOpen, ListChecks, Sparkles, Flame, Gauge, TrendingUp, Crown, RotateCcw,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import api from '../api/client';
import type { TestResult, Test, Question } from '../types';
import LoadingSpinner from '../components/LoadingSpinner';
import { usePageTitle } from '../hooks/usePageTitle';
import { mistakesUrl } from '../lib/mistakes';
import TypedReview from '../components/TypedReview';
import MathText from '../components/MathText';

export default function Results() {
  const { id, resultId } = useParams<{ id: string; resultId: string }>();
  const [result, setResult] = useState<TestResult | null>(null);
  const [test, setTest] = useState<Test | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  usePageTitle(test && `Результат: ${test.title}`);

  useEffect(() => {
    api
      .get(`/tests/${id}/results/${resultId}`)
      .then(({ data }) => {
        setResult(data.result);
        setTest(data.test);
        setQuestions(data.questions);
      })
      .catch((err) => setError(err.response?.data?.error || 'Результат не найден'))
      .finally(() => setLoading(false));
  }, [id, resultId]);

  if (loading) return <LoadingSpinner label="Загрузка результатов..." />;
  if (error || !result || !test) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <p className="text-atlas-danger">{error || 'Не удалось загрузить результаты'}</p>
        <Link to="/" className="btn-secondary mt-4">На главную</Link>
      </div>
    );
  }

  const pct = result.total > 0 ? Math.round((result.score / result.total) * 100) : 0;
  const formatTime = (s: number) =>
    s < 60 ? `${s} сек` : `${Math.floor(s / 60)} мин ${s % 60} сек`;

  const grade =
    pct >= 90 ? { label: 'Отлично.', short: 'Отлично', color: 'var(--success)', soft: 'var(--success-soft)', Icon: Trophy } :
    pct >= 75 ? { label: 'Хорошее владение материалом.', short: 'Хороший результат', color: 'var(--success)', soft: 'var(--success-soft)', Icon: Award } :
    pct >= 60 ? { label: 'Удовлетворительно.', short: 'Удовлетворительно', color: 'var(--accent)', soft: 'var(--accent-soft)', Icon: Target } :
    { label: 'Стоит повторить материал.', short: 'Нужно повторить', color: 'var(--danger)', soft: 'var(--danger-soft)', Icon: BookOpen };

  const wrongAnswers = result.answers.filter((a) => !a.correct);
  // Longest run of correct answers, in the order they were given
  let bestStreak = 0;
  for (let run = 0, i = 0; i < result.answers.length; i++) {
    run = result.answers[i].correct ? run + 1 : 0;
    bestStreak = Math.max(bestStreak, run);
  }
  const perQuestion = result.total > 0 ? Math.round(result.time_spent / result.total) : 0;
  const nextGrade = [{ at: 60, name: 'Удовлетворительно' }, { at: 75, name: 'Хорошо' }, { at: 90, name: 'Отлично' }, { at: 100, name: '100%' }]
    .find((g) => pct < g.at);
  let toNext = 0;
  if (nextGrade && result.total > 0) {
    toNext = 1;
    while (result.score + toNext < result.total && Math.round(((result.score + toNext) / result.total) * 100) < nextGrade.at) toNext++;
  }
  const openMistake = (qid: number) => {
    setShowErrors(true);
    requestAnimationFrame(() => {
      const el = document.getElementById(`mistake-${qid}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.classList.remove('result-flash');
      void el?.offsetWidth;
      el?.classList.add('result-flash');
    });
  };

  const modeLabel = result.mode === 'exam' ? 'Экзамен' : result.mode === 'sprint' ? 'Быстрый тест'
    : result.mode === 'mistakes' ? 'Работа над ошибками' : 'Полный тест';
  const isMistakesRun = result.mode === 'mistakes';
  const retryUrl = mistakesUrl(id!, result.id);
  const skipped = wrongAnswers.filter((a) => a.selected.length === 0 && !a.text).length;
  const date = result.created_at
    ? new Date(result.created_at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
    : '';

  return (
    <div className="screen-in max-w-[920px] mx-auto px-[18px] sm:px-8 pt-9 pb-14">
      <Link to={`/tests/${id}`} className="btn-ghost btn-sm pl-0 mb-[18px]">
        <ArrowLeft size={14} /> К тесту
      </Link>

      <div className="eyebrow mb-3 !text-atlas-ink-2">Результат · {modeLabel}{date && ` · ${date}`}</div>
      <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0 mb-2 max-w-[640px]">
        <span style={{ color: grade.color }}>{pct}%</span>
        <em className="text-atlas-ink-2"> — </em>
        {grade.label}
      </h1>
      <p className="text-[14px] text-atlas-ink-2 mb-6">{test.title}</p>

      {/* Score panel */}
      <section
        className="result-hero card relative overflow-hidden p-5 sm:p-7 mb-7"
        style={{ '--tone': grade.color, '--tone-soft': grade.soft } as React.CSSProperties}
      >
        <div className="relative grid gap-6 sm:gap-9 items-center sm:grid-cols-[188px_1fr]">
          <div className="relative">
            <ScoreRing percent={pct} />
            {pct >= 80 && <ResultConfetti />}
          </div>

          <div className="min-w-0">
            <div className="flex items-center justify-between gap-3 flex-wrap mb-3.5">
              <span className="result-grade-chip">
                <grade.Icon size={13} strokeWidth={2.25} />
                {grade.short}
              </span>
              <span className="metric text-[12px] text-atlas-ink-2">
                <span className="text-atlas-ink">{result.score}</span> из {result.total} вопросов
              </span>
            </div>

            <ResultBar correct={result.score} total={result.total} />

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-[0.85fr_0.85fr_1.3fr] result-stats">
              <Tally icon={CheckCircle2} label="правильно" value={String(result.score)} color="var(--success)" soft="var(--success-soft)" />
              <Tally icon={XCircle} label="ошибок" value={String(result.total - result.score)} color="var(--danger)" soft="var(--danger-soft)" />
              <Tally icon={Clock} label="время" value={<TimeValue seconds={result.time_spent} />} title={formatTime(result.time_spent)} color="var(--accent)" soft="var(--accent-soft)" />
            </div>
          </div>
        </div>
      </section>

      {/* Insights */}
      <div className="grid gap-2.5 sm:grid-cols-3 mb-2.5">
        <Insight
          icon={Flame} color="var(--accent)" soft="var(--accent-soft)" delay={120}
          label="Лучшая серия"
          value={<>{bestStreak}<span className="result-unit">{plural(bestStreak, 'ответ', 'ответа', 'ответов')} подряд</span></>}
          hint={bestStreak === result.total && result.total > 0 ? 'Без единой осечки' : 'Правильных без ошибки'}
        />
        <Insight
          icon={Gauge} color="var(--info)" soft="var(--info-soft)" delay={180}
          label="Темп"
          value={<>{perQuestion}<span className="result-unit">сек на вопрос</span></>}
          hint={perQuestion <= 20 ? 'Быстро и уверенно' : perQuestion <= 45 ? 'Спокойный темп' : 'Вдумчиво, без спешки'}
        />
        <Insight
          icon={nextGrade ? TrendingUp : Crown} color="var(--success)" soft="var(--success-soft)" delay={240}
          label={nextGrade ? `До «${nextGrade.name}»` : 'Максимум'}
          value={nextGrade
            ? <>+{toNext}<span className="result-unit">{plural(toNext, 'правильный', 'правильных', 'правильных')}</span></>
            : <>100<span className="result-unit">% — идеально</span></>}
          hint={nextGrade ? 'Столько не хватило до следующей оценки' : 'Лучше уже не бывает'}
        />
      </div>

      {/* Answer map */}
      {result.answers.length > 0 && (
        <div className="result-panel mb-7 up-fade-in" style={{ animationDelay: '300ms' }}>
          <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
            <span className="text-[13.5px] font-medium text-atlas-ink">Карта ответов</span>
            <span className="flex items-center gap-3 text-[12px] text-atlas-ink-2">
              <span className="inline-flex items-center gap-1.5"><i className="result-dot result-dot-ok" />верно</span>
              <span className="inline-flex items-center gap-1.5"><i className="result-dot result-dot-bad" />ошибка · нажмите, чтобы открыть</span>
            </span>
          </div>
          <div className="result-map">
            {result.answers.map((a, i) => (
              <button
                key={a.question_id}
                type="button"
                disabled={a.correct}
                onClick={() => openMistake(a.question_id)}
                title={a.correct ? `Вопрос ${i + 1}: верно` : `Вопрос ${i + 1}: ошибка`}
                className={`result-cell ${a.correct ? 'is-ok' : 'is-bad'}`}
                style={{ animationDelay: `${350 + Math.min(i, 60) * 12}ms` }}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Retry only the wrong ones */}
      {wrongAnswers.length > 0 && (
        <div className="result-retry up-fade-in mb-3" style={{ animationDelay: '360ms' }}>
          <span className="result-retry-icon">
            <RotateCcw size={17} strokeWidth={2.2} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-medium text-atlas-ink">
              {isMistakesRun ? 'Остались ошибки — ещё круг' : 'Работа над ошибками'}
            </div>
            <div className="text-[12.5px] text-atlas-ink-2 mt-0.5">
              {wrongAnswers.length} {plural(wrongAnswers.length, 'вопрос', 'вопроса', 'вопросов')}
              {skipped > 0 ? ` (из них без ответа: ${skipped})` : ''}
              {' '}— пройдите только {wrongAnswers.length === 1 ? 'его' : 'их'}, с проверкой сразу и объяснениями ИИ.
            </div>
          </div>
          <Link to={retryUrl} className="btn-primary result-retry-btn">
            Пройти только неверные
            <span className="result-retry-count">{wrongAnswers.length}</span>
          </Link>
        </div>
      )}

      {/* Mistakes */}
      {wrongAnswers.length > 0 && (
        <>
          <button
            onClick={() => setShowErrors(!showErrors)}
            className="result-toggle w-full flex items-center justify-between gap-3 mb-3 group"
          >
            <span className="flex items-center gap-3 min-w-0">
              <span className="w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 bg-atlas-danger-soft text-atlas-danger">
                <ListChecks size={15} />
              </span>
              <span className="text-left min-w-0">
                <span className="block text-[13.5px] text-atlas-ink font-medium">Разбор ошибок</span>
                <span className="block text-[12px] text-atlas-ink-2">
                  {wrongAnswers.length} {plural(wrongAnswers.length, 'вопрос', 'вопроса', 'вопросов')} с правильными ответами
                </span>
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-atlas-ink-2 group-hover:text-atlas-ink shrink-0">
              {showErrors ? 'Скрыть' : 'Показать'}
              <ChevronDown size={13} className={`transition-transform ${showErrors ? 'rotate-180' : ''}`} />
            </span>
          </button>

          {showErrors && (
            <div className="flex flex-col gap-2.5">
              {wrongAnswers.map((ans, wi) => {
                const q = questions.find((x) => x.id === ans.question_id);
                if (!q) return null;
                const qi = result.answers.indexOf(ans);
                const multi = q.type === 'multiple';
                return (
                  <div key={ans.question_id} id={`mistake-${ans.question_id}`} className="card p-[18px] up-fade-in scroll-mt-24" style={{ animationDelay: `${Math.min(wi, 8) * 40}ms` }}>
                    <div className="flex gap-3.5 items-start mb-3">
                      <span className="w-[26px] h-[26px] rounded-[5px] inline-flex items-center justify-center shrink-0 bg-atlas-danger-soft text-atlas-danger">
                        <X size={13} strokeWidth={3} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-[11px] text-atlas-ink-3 mb-1">ВОПРОС {String(qi + 1).padStart(2, '0')}</div>
                        <div className="text-sm text-atlas-ink leading-normal whitespace-pre-line break-words"><MathText text={q.text} /></div>
                      </div>
                    </div>
                    <div className="pl-10 flex flex-col gap-1.5">
                      {q.type === 'text' ? (
                        <TypedReview typed={ans.text} accepted={q.options} unchecked={ans.unchecked} />
                      ) : q.options.map((opt, oi) => {
                        const isCorrect = q.correct_answers.includes(oi);
                        const wasSelected = ans.selected.includes(oi);
                        const color = isCorrect ? 'var(--success)' : wasSelected ? 'var(--danger)' : 'var(--ink-2)';
                        return (
                          <div key={oi} className="flex items-center gap-2.5 text-[12.5px]" style={{ color }}>
                            <span
                              className={`w-3.5 h-3.5 inline-flex items-center justify-center shrink-0 border-[1.5px] border-current ${multi ? 'rounded-[3px]' : 'rounded-full'}`}
                              style={{ background: isCorrect || wasSelected ? color : 'transparent', color: isCorrect || wasSelected ? 'var(--bg)' : undefined }}
                            >
                              {isCorrect && <Check size={9} strokeWidth={3} />}
                              {wasSelected && !isCorrect && <X size={9} strokeWidth={3} />}
                            </span>
                            <span className="min-w-0 flex-1 break-words"><MathText text={opt} pictures="inline" /></span>
                            {wasSelected && !isCorrect && <span className="metric text-[10px] text-atlas-danger">ВАШ ОТВЕТ</span>}
                            {isCorrect && <span className="metric text-[10px] text-atlas-success">ПРАВИЛЬНО</span>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {wrongAnswers.length === 0 && result.total > 0 && (
        <div className="result-toggle flex items-center gap-3 cursor-default">
          <span className="w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 bg-atlas-success-soft text-atlas-success">
            <Sparkles size={15} />
          </span>
          <span className="text-[13.5px] text-atlas-ink">
            {isMistakesRun ? 'Все ошибки исправлены — отличная работа.' : 'Ни одной ошибки — чистый результат.'}
          </span>
        </div>
      )}

      <div className="mt-8 flex gap-2.5 justify-center flex-wrap">
        {wrongAnswers.length > 0 && (
          <Link to={retryUrl} className="btn-primary btn-lg">
            <RotateCcw size={14} /> Пройти только неверные
          </Link>
        )}
        <Link
          to={`/tests/${id}/take?mode=${isMistakesRun ? 'normal' : result.mode}${result.mode === 'exam' ? `&count=${result.total}` : ''}`}
          className={wrongAnswers.length > 0 ? 'btn-secondary btn-lg' : 'btn-primary btn-lg'}
        >
          {isMistakesRun ? 'Пройти весь тест' : 'Пройти ещё раз'} <ArrowRight size={14} />
        </Link>
        <Link to={`/tests/${id}`} className="btn-secondary btn-lg">Назад к тесту</Link>
        <Link to="/" className="btn-ghost btn-lg">В каталог</Link>
      </div>
    </div>
  );
}

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function Tally({ icon: Icon, label, value, color, soft, title }: {
  icon: LucideIcon; label: string; value: React.ReactNode; color: string; soft: string; title?: string;
}) {
  return (
    <div className="result-stat flex items-center gap-3 min-w-0" title={title}>
      <span
        className="w-9 h-9 rounded-[10px] inline-flex items-center justify-center shrink-0"
        style={{ background: soft, color }}
      >
        <Icon size={16} strokeWidth={2} />
      </span>
      <div className="min-w-0 flex-1 flex items-baseline justify-between gap-3 sm:block">
        <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-atlas-ink-2 order-first sm:mt-1 sm:order-last">{label}</div>
        <div className="text-[20px] sm:text-[23px] font-medium leading-[1.15] tracking-[-0.01em] tabular-nums text-atlas-ink whitespace-nowrap">{value}</div>
      </div>
    </div>
  );
}

function Insight({ icon: Icon, color, soft, label, value, hint, delay }: {
  icon: LucideIcon; color: string; soft: string; label: string; value: React.ReactNode; hint: string; delay: number;
}) {
  return (
    <div className="result-panel result-insight up-fade-in" style={{ animationDelay: `${delay}ms`, '--ic': color } as React.CSSProperties}>
      <div className="flex items-center gap-2 mb-2.5">
        <span className="w-7 h-7 rounded-lg inline-flex items-center justify-center" style={{ background: soft, color }}>
          <Icon size={14} strokeWidth={2.2} />
        </span>
        <span className="text-[12.5px] font-medium text-atlas-ink-2">{label}</span>
      </div>
      <div className="text-[24px] font-medium leading-none tracking-[-0.01em] tabular-nums text-atlas-ink">{value}</div>
      <div className="text-[12px] text-atlas-ink-2 mt-2">{hint}</div>
    </div>
  );
}

const CONFETTI_COLORS = ['var(--accent)', 'var(--accent-2)', 'var(--success)', 'var(--info)', 'var(--danger)'];

function ResultConfetti() {
  const [pieces] = useState(() =>
    prefersReducedMotion() ? [] : Array.from({ length: 40 }, (_, i) => {
      const angle = (Math.PI * 2 * i) / 40 + Math.random() * 0.3;
      const dist = 100 + Math.random() * 120;
      return {
        dx: `${Math.cos(angle) * dist}px`,
        dy: `${Math.sin(angle) * dist + 50}px`,
        rot: `${Math.random() * 720 - 360}deg`,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        delay: `${0.9 + Math.random() * 0.2}s`,
      };
    })
  );
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          className="up-confetti"
          style={{ background: p.color, opacity: 0, animationDelay: p.delay, ['--dx' as string]: p.dx, ['--dy' as string]: p.dy, ['--rot' as string]: p.rot } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

function TimeValue({ seconds }: { seconds: number }) {
  const unit = 'text-[13px] font-normal text-atlas-ink-2 ml-0.5 mr-1.5 last:mr-0';
  const m = Math.floor(seconds / 60);
  const sec = seconds % 60;
  return (
    <>
      {m > 0 && <>{m}<span className={unit}>мин</span></>}
      {sec}<span className={unit}>сек</span>
    </>
  );
}

function ResultBar({ correct, total }: { correct: number; total: number }) {
  const [shown, setShown] = useState(prefersReducedMotion());
  useEffect(() => {
    const t = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(t);
  }, []);
  const ok = total > 0 ? (correct / total) * 100 : 0;
  const bad = total > 0 ? 100 - ok : 0;
  return (
    <div className="result-bar" role="img" aria-label={`Правильно ${correct} из ${total}`}>
      <span className="result-bar-ok" style={{ width: shown ? `${ok}%` : 0 }} />
      <span className="result-bar-bad" style={{ width: shown ? `${bad}%` : 0 }} />
    </div>
  );
}

function ScoreRing({ percent }: { percent: number }) {
  const size = 188;
  const cx = size / 2;
  const r = 74;
  const c = 2 * Math.PI * r;
  const reduced = prefersReducedMotion();
  const [shown, setShown] = useState(reduced);
  const [count, setCount] = useState(reduced ? percent : 0);

  useEffect(() => {
    if (reduced) return;
    const raf = requestAnimationFrame(() => setShown(true));
    const dur = 1100;
    let start = 0;
    let id = 0;
    const step = (t: number) => {
      if (!start) start = t;
      const k = Math.min(1, (t - start) / dur);
      setCount(Math.round(percent * (1 - Math.pow(1 - k, 3))));
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); cancelAnimationFrame(id); };
  }, [percent, reduced]);

  const off = c - ((shown ? percent : 0) / 100) * c;
  const ticks = Array.from({ length: 48 }, (_, i) => i);

  return (
    <div className="relative mx-auto sm:mx-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="block">
        <defs>
          <linearGradient id="score-ring-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: 'var(--accent-2)' }} />
            <stop offset="100%" style={{ stopColor: 'var(--accent)' }} />
          </linearGradient>
        </defs>
        {ticks.map((i) => {
          const a = (i / ticks.length) * Math.PI * 2 - Math.PI / 2;
          const r1 = 88, r2 = i % 4 === 0 ? 84 : 86;
          const lit = shown && i / ticks.length < percent / 100;
          return (
            <line
              key={i}
              x1={cx + r1 * Math.cos(a)} y1={cx + r1 * Math.sin(a)}
              x2={cx + r2 * Math.cos(a)} y2={cx + r2 * Math.sin(a)}
              strokeWidth={1.25} strokeLinecap="round"
              style={{
                stroke: lit ? 'var(--accent-line)' : 'var(--border)',
                transition: `stroke .3s ease ${reduced ? 0 : (i / ticks.length) * 1.1}s`,
              }}
            />
          );
        })}
        <circle cx={cx} cy={cx} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={12} />
        <circle
          cx={cx} cy={cx} r={r} fill="none" stroke="url(#score-ring-grad)" strokeWidth={12}
          strokeDasharray={c} strokeDashoffset={off} strokeLinecap="round" transform={`rotate(-90 ${cx} ${cx})`}
          className="result-ring-arc"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="flex items-baseline leading-none text-atlas-ink">
          <span className="text-[50px] font-semibold tracking-[-0.04em] tabular-nums">{count}</span>
          <span className="text-[26px] font-medium text-atlas-ink-2 ml-0.5">%</span>
        </div>
      </div>
    </div>
  );
}
