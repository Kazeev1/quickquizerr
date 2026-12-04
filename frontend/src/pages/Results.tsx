import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Check, X, ArrowLeft, ArrowRight, ChevronDown } from 'lucide-react';
import api from '../api/client';
import type { TestResult, Test, Question } from '../types';
import LoadingSpinner from '../components/LoadingSpinner';

export default function Results() {
  const { id, resultId } = useParams<{ id: string; resultId: string }>();
  const [result, setResult] = useState<TestResult | null>(null);
  const [test, setTest] = useState<Test | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showErrors, setShowErrors] = useState(false);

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
    pct >= 90 ? { label: 'Отлично.', color: 'var(--success)' } :
    pct >= 75 ? { label: 'Хорошее владение материалом.', color: 'var(--success)' } :
    pct >= 60 ? { label: 'Удовлетворительно.', color: 'var(--accent)' } :
    { label: 'Стоит повторить материал.', color: 'var(--danger)' };

  const wrongAnswers = result.answers.filter((a) => !a.correct);
  const modeLabel = result.mode === 'exam' ? 'Экзамен' : (result.mode as string) === 'sprint' ? 'Быстрый тест' : 'Полный тест';
  const date = result.created_at
    ? new Date(result.created_at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
    : '';

  return (
    <div className="screen-in max-w-[920px] mx-auto px-[18px] sm:px-8 pt-9 pb-14">
      <Link to={`/tests/${id}`} className="btn-ghost btn-sm pl-0 mb-[18px]">
        <ArrowLeft size={14} /> К тесту
      </Link>

      <div className="eyebrow mb-3">Результат · {modeLabel}{date && ` · ${date}`}</div>
      <h1 className="text-[28px] sm:text-[40px] leading-[1.08] text-atlas-ink m-0 mb-2 max-w-[640px]">
        <span style={{ color: grade.color }}>{pct}%</span>
        <em className="text-atlas-ink-2"> — </em>
        {grade.label}
      </h1>
      <p className="text-[13.5px] text-atlas-ink-3 mb-6">{test.title}</p>

      {/* Score panel */}
      <div className="card p-6 mb-7">
        <div className="grid gap-7 items-center sm:grid-cols-[180px_1fr]">
          <ScoreDonut percent={pct} />
          <div className="grid grid-cols-3 gap-4">
            <Tally label="правильно" value={String(result.score)} color="var(--success)" />
            <Tally label="ошибок" value={String(result.total - result.score)} color="var(--danger)" />
            <Tally label="время" value={formatTime(result.time_spent)} color="var(--ink)" />
          </div>
        </div>
      </div>

      {/* Mistakes */}
      {wrongAnswers.length > 0 && (
        <>
          <button
            onClick={() => setShowErrors(!showErrors)}
            className="w-full flex items-center justify-between mb-3 group"
          >
            <span className="eyebrow">Разбор ошибок · {wrongAnswers.length}</span>
            <span className="inline-flex items-center gap-1 text-xs text-atlas-ink-3 group-hover:text-atlas-ink">
              {showErrors ? 'Скрыть' : 'Показать'}
              <ChevronDown size={12} className={`transition-transform ${showErrors ? 'rotate-180' : ''}`} />
            </span>
          </button>

          {showErrors && (
            <div className="flex flex-col gap-2.5">
              {wrongAnswers.map((ans) => {
                const q = questions.find((x) => x.id === ans.question_id);
                if (!q) return null;
                const qi = questions.indexOf(q);
                const multi = q.correct_answers.length > 1;
                return (
                  <div key={ans.question_id} className="card p-[18px]">
                    <div className="flex gap-3.5 items-start mb-3">
                      <span className="w-[26px] h-[26px] rounded-[5px] inline-flex items-center justify-center shrink-0 bg-atlas-danger-soft text-atlas-danger">
                        <X size={13} strokeWidth={3} />
                      </span>
                      <div className="flex-1">
                        <div className="font-mono text-[11px] text-atlas-muted mb-1">ВОПРОС {String(qi + 1).padStart(2, '0')}</div>
                        <div className="text-sm text-atlas-ink leading-normal">{q.text}</div>
                      </div>
                    </div>
                    <div className="pl-10 flex flex-col gap-1.5">
                      {q.options.map((opt, oi) => {
                        const isCorrect = q.correct_answers.includes(oi);
                        const wasSelected = ans.selected.includes(oi);
                        const color = isCorrect ? 'var(--success)' : wasSelected ? 'var(--danger)' : 'var(--ink-3)';
                        return (
                          <div key={oi} className="flex items-center gap-2.5 text-[12.5px]" style={{ color }}>
                            <span
                              className={`w-3.5 h-3.5 inline-flex items-center justify-center shrink-0 border-[1.5px] border-current ${multi ? 'rounded-[3px]' : 'rounded-full'}`}
                              style={{ background: isCorrect || wasSelected ? color : 'transparent', color: isCorrect || wasSelected ? 'var(--bg)' : undefined }}
                            >
                              {isCorrect && <Check size={9} strokeWidth={3} />}
                              {wasSelected && !isCorrect && <X size={9} strokeWidth={3} />}
                            </span>
                            <span className="flex-1">{opt}</span>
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

      <div className="mt-7 flex gap-2.5 justify-center flex-wrap">
        <Link to={`/tests/${id}/take?mode=${result.mode}`} className="btn-primary btn-lg">
          Пройти ещё раз <ArrowRight size={14} />
        </Link>
        <Link to={`/tests/${id}`} className="btn-secondary btn-lg">Назад к тесту</Link>
        <Link to="/" className="btn-ghost btn-lg">В каталог</Link>
      </div>
    </div>
  );
}

function Tally({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div>
      <div className="metric text-[22px] leading-[1.1]" style={{ color }}>{value}</div>
      <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-atlas-muted mt-1">{label}</div>
    </div>
  );
}

function ScoreDonut({ percent }: { percent: number }) {
  const r = 60;
  const c = 2 * Math.PI * r;
  const off = c - (percent / 100) * c;
  return (
    <div className="relative w-40 h-40 mx-auto sm:mx-0">
      <svg width={160} height={160} viewBox="0 0 160 160">
        <circle cx={80} cy={80} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={10} />
        <circle
          cx={80} cy={80} r={r} fill="none" stroke="var(--accent)" strokeWidth={10}
          strokeDasharray={c} strokeDashoffset={off} strokeLinecap="round" transform="rotate(-90 80 80)"
          style={{ transition: 'stroke-dashoffset 1s ease-out' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="metric text-[34px] leading-none tracking-[-0.02em] text-atlas-ink">{percent}</div>
        <div className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-atlas-muted mt-1">из 100</div>
      </div>
    </div>
  );
}
