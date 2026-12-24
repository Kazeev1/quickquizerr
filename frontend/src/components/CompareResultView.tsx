import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle, ListPlus, Loader2, Plus } from 'lucide-react';
import api from '../api/client';
import type { CompareResult, OpenedCompareJob } from '../lib/compareJobs';
import CompareReport, { SourceBadge } from './CompareReport';
import UniversityField from './UniversityField';
import WorkProgress from './WorkProgress';
import MathText from './MathText';

interface Props {
  job: OpenedCompareJob;
  result: CompareResult;
  /** A test started being created: the page should follow job.creating. */
  onCreating: () => void;
}

/** Finished comparison: numbers, overlap report, unique questions and «Создать тест» from them. */
export default function CompareResultView({ job, result, onCreating }: Props) {
  const navigate = useNavigate();
  const [onlyNew, setOnlyNew] = useState(true);
  /** Unique list filter: questions of one source; `exclusive` = found in no other source. */
  const [srcFilter, setSrcFilter] = useState<{ index: number; exclusive: boolean } | null>(null);
  const uniqueListRef = useRef<HTMLDivElement>(null);

  // Create test form
  const [showForm, setShowForm] = useState(false);
  const [testTitle, setTestTitle] = useState('');
  const [testUniversity, setTestUniversity] = useState('');
  const [testAccess, setTestAccess] = useState('public');
  const [creating, setCreating] = useState(false);
  /** «Создать ещё один» was pressed for this test: show the form button again. */
  const [dismissed, setDismissed] = useState<number | null>(null);
  const creation = job.creating;
  const created = job.created_test_id !== dismissed ? job.created_test_id : null;
  const [error, setError] = useState('');

  const hasTests = result.new_count != null;
  const shownQuestions = result.unique_questions.filter((q) => {
    if (hasTests && onlyNew && q.source_kind !== 'file') return false;
    if (srcFilter) {
      if (!q.sources.includes(srcFilter.index)) return false;
      if (srcFilter.exclusive && q.sources.length > 1) return false;
    }
    return true;
  });
  // How many unique questions each source holds (for the filter pills)
  const perSource = result.files.map((_, i) => result.unique_questions.filter((q) => q.sources.includes(i)).length);

  const pickSource = (index: number, exclusive: boolean) => {
    setSrcFilter({ index, exclusive });
    setOnlyNew(false);
    requestAnimationFrame(() => uniqueListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const targets = job.append_targets.filter((t) => t.missing > 0);
  const [appending, setAppending] = useState(false);
  const handleAppend = async (testId: number) => {
    setAppending(true);
    setError('');
    try {
      await api.post(`/compare/${job.id}/append`, { test_id: testId });
      onCreating();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Не удалось дополнить тест');
    } finally {
      setAppending(false);
    }
  };

  const handleCreateTest = async () => {
    if (!testTitle.trim() || shownQuestions.length === 0) return;
    setCreating(true);
    setError('');
    try {
      await api.post(`/compare/${job.id}/test`, {
        title: testTitle.trim(),
        university: testUniversity.trim(),
        access_type: testAccess,
        questions: shownQuestions.map((q) => result.unique_questions.indexOf(q)),
      });
      onCreating();
    } catch (err: any) {
      setError(err.response?.data?.error || 'Ошибка создания теста');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Summary cards */}
      <div className={`grid gap-2 sm:gap-3 ${hasTests ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
        <div className="card p-4 text-center">
          <p className="text-2xl font-bold text-atlas-ink">{result.total_count}</p>
          <p className="text-xs text-atlas-ink-3 mt-1">Всего вопросов</p>
        </div>
        <div className="card p-4 text-center border-atlas-success-soft bg-atlas-success-soft">
          <p className="text-2xl font-bold text-atlas-success">{result.unique_count}</p>
          <p className="text-xs text-atlas-success mt-1">Уникальных</p>
        </div>
        <div className="card p-4 text-center border-atlas-accent-line bg-atlas-accent-soft">
          <p className="text-2xl font-bold text-atlas-accent">{result.duplicate_count}</p>
          <p className="text-xs text-atlas-accent mt-1">Дубликатов</p>
        </div>
        {hasTests && (
          <div className="card p-4 text-center border-atlas-info-soft bg-atlas-info-soft">
            <p className="text-2xl font-bold text-atlas-info">{result.new_count}</p>
            <p className="text-xs text-atlas-info mt-1">Нет в тестах</p>
          </div>
        )}
      </div>

      <CompareReport files={result.files} duplicates={result.duplicates} onPickSource={pickSource} />

      {/* Unique questions list */}
      <div className="card p-4 scroll-mt-20" ref={uniqueListRef}>
        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <h3 className="font-semibold text-sm text-atlas-ink-2">
            {hasTests && onlyNew ? 'Вопросы, которых нет в тестах' : 'Уникальные вопросы'} ({shownQuestions.length})
          </h3>
          {hasTests && (
            <div className="seg" role="tablist" aria-label="Какие вопросы показать">
              <button
                role="tab"
                aria-selected={onlyNew}
                className={`seg-btn ${onlyNew ? 'is-active' : ''}`}
                onClick={() => setOnlyNew(true)}
              >
                Новые
              </button>
              <button
                role="tab"
                aria-selected={!onlyNew}
                className={`seg-btn ${!onlyNew ? 'is-active' : ''}`}
                onClick={() => setOnlyNew(false)}
              >
                Все уникальные
              </button>
            </div>
          )}
        </div>
        {result.files.length > 1 && (
          <div className="mb-3 space-y-2">
            <div className="cmp-filter" role="group" aria-label="Фильтр по источнику">
              <button
                type="button"
                className={`cmp-filter-btn ${!srcFilter ? 'is-active' : ''}`}
                onClick={() => setSrcFilter(null)}
              >
                Все источники
              </button>
              {result.files.map((f, i) => (
                <button
                  key={i}
                  type="button"
                  className={`cmp-filter-btn ${srcFilter?.index === i ? 'is-active' : ''}`}
                  onClick={() => setSrcFilter({ index: i, exclusive: srcFilter?.exclusive ?? false })}
                  title={f.name}
                >
                  <SourceBadge index={i} name={f.name} />
                  <span className="cmp-filter-count">{perSource[i]}</span>
                </button>
              ))}
            </div>
            {srcFilter && (
              <label className="inline-flex items-center gap-2 text-xs text-atlas-ink-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="accent-[var(--accent)]"
                  checked={srcFilter.exclusive}
                  onChange={(e) => setSrcFilter({ ...srcFilter, exclusive: e.target.checked })}
                />
                Только те, которых нет в других источниках
              </label>
            )}
          </div>
        )}
        {shownQuestions.length === 0 && (
          <p className="text-sm text-atlas-ink-2 py-2">
            {srcFilter
              ? srcFilter.exclusive
                ? 'У этого источника нет своих вопросов: все они есть в других.'
                : 'Под этот фильтр вопросов нет.'
              : 'Все вопросы из файлов уже есть в выбранных тестах.'}
          </p>
        )}
        <div className="space-y-2 max-h-96 overflow-y-auto">
          {shownQuestions.map((q, i) => (
            <div key={i} className="text-sm border-b border-atlas-border pb-2 last:border-0 last:pb-0">
              <div className="flex items-start gap-2">
                <span className="text-xs font-bold text-atlas-accent shrink-0 mt-0.5">{i + 1}</span>
                <div className="min-w-0">
                  <p className="text-atlas-ink whitespace-pre-line break-words"><MathText text={q.text} /></p>
                  <div className="flex items-center gap-1.5 flex-wrap mt-1">
                      {q.sources.length > 1 && <span className="text-xs text-atlas-ink-2">Есть в:</span>}
                      {q.sources.map((si) => (
                        <SourceBadge key={si} index={si} name={result.files[si]?.name} />
                      ))}
                    </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {(error || creation?.error) && (
        <div className="alert-error flex items-center gap-2">
          <AlertCircle size={16} className="shrink-0" /> {error || creation?.error}
        </div>
      )}

      {creation?.kind === 'append' && creation.status === 'done' && (
        <div className="card p-5 border-atlas-success-soft bg-atlas-success-soft text-center">
          <CheckCircle size={32} className="mx-auto text-atlas-success mb-2" />
          <p className="font-semibold text-atlas-success mb-3 break-words">
            «{creation.title}» дополнен, добавлено вопросов: {creation.added}
          </p>
          <div className="flex gap-2 justify-center flex-wrap">
            {creation.pending > 0 && (
              <button onClick={() => navigate(`/tests/${creation.test_id}/edit`)} className="btn-secondary btn-sm">
                Проверить вопросы: {creation.pending}
              </button>
            )}
            <button onClick={() => navigate(`/tests/${creation.test_id}`)} className="btn-primary btn-sm">
              Открыть тест
            </button>
          </div>
        </div>
      )}

      {/* Add what is missing to a compared test */}
      {creation?.status !== 'running' && !showForm && targets.map((t) => (
        <button
          key={t.id}
          onClick={() => handleAppend(t.id)}
          disabled={appending}
          className="btn-primary w-full min-h-[44px] whitespace-normal text-left"
        >
          {appending ? <Loader2 size={16} className="shrink-0 animate-spin" /> : <ListPlus size={16} className="shrink-0" />}
          <span className="min-w-0 break-words">Дополнить «{t.title}», недостающих вопросов: {t.missing}</span>
        </button>
      ))}

      {/* Create test */}
      {creation?.status === 'running' ? (
        <div className="card p-5">
          <h3 className="font-semibold mb-3 break-words">{creation.kind === 'append' ? `Дополняю «${creation.title}»` : 'Создаю тест'}</h3>
          <WorkProgress
            label={creation.total ? `Ищу ответы: ${creation.done} из ${creation.total}` : 'Сохраняю вопросы'}
            name="Ход сохранения вопросов"
            percent={creation.total ? Math.min(99, Math.round((creation.done / creation.total) * 100)) : 99}
          />
          <p className="text-xs text-atlas-ink-2 mt-3">Можно уйти со страницы, вопросы сохранятся</p>
        </div>
      ) : !created ? (
        shownQuestions.length === 0 ? null : !showForm ? (
          <button onClick={() => setShowForm(true)} className={`${targets.length ? 'btn-secondary' : 'btn-primary'} w-full min-h-[44px] whitespace-normal text-left`}>
            <Plus size={16} /> Создать тест из {shownQuestions.length}{' '}
            {hasTests && onlyNew ? 'новых' : 'уникальных'} вопросов
          </button>
        ) : (
          <div className="card p-5">
            <h3 className="font-semibold mb-4">Создать тест</h3>
            <div className="space-y-3">
              <input
                className="input"
                placeholder="Название теста *"
                value={testTitle}
                onChange={(e) => setTestTitle(e.target.value)}
              />
              <UniversityField
                placeholder="Университет (необязательно)"
                value={testUniversity}
                onChange={setTestUniversity}
              />
              <select className="input" value={testAccess} onChange={(e) => setTestAccess(e.target.value)}>
                <option value="public">Публичный</option>
                <option value="private">Приватный (по ссылке)</option>
              </select>
              <div className="flex gap-2">
                <button onClick={() => setShowForm(false)} className="btn-secondary flex-1">Отмена</button>
                <button
                  onClick={handleCreateTest}
                  disabled={creating || !testTitle.trim()}
                  className="btn-primary flex-1"
                >
                  {creating ? <><Loader2 size={14} className="animate-spin" /> Создаю...</> : 'Создать тест'}
                </button>
              </div>
            </div>
          </div>
        )
      ) : (
        <div className="card p-5 border-atlas-success-soft bg-atlas-success-soft text-center">
          <CheckCircle size={32} className="mx-auto text-atlas-success mb-2" />
          <p className="font-semibold text-atlas-success mb-3">Тест создан</p>
          <div className="flex gap-2 justify-center flex-wrap">
            <button onClick={() => navigate(`/tests/${created}/edit`)} className="btn-secondary btn-sm">
              {job.created_pending ? `Проверить вопросы: ${job.created_pending}` : 'Редактировать'}
            </button>
            <button onClick={() => navigate(`/tests/${created}`)} className="btn-primary btn-sm">
              Открыть тест
            </button>
              <button onClick={() => { setTestTitle(''); setShowForm(false); setDismissed(created); }} className="btn-ghost btn-sm">
                Создать ещё один
              </button>
          </div>
        </div>
      )}
    </div>
  );
}
