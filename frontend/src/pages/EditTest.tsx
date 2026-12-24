import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { Plus, Trash2, Save, CheckCircle, X, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';
import api from '../api/client';
import type { Test, Question, PendingQuestion, QuestionType } from '../types';
import LoadingSpinner from '../components/LoadingSpinner';
import UniversityField from '../components/UniversityField';
import AcceptedAnswers from '../components/AcceptedAnswers';
import QuestionTypeSelect from '../components/QuestionTypeSelect';
import { type QuestionBody, acceptedBody, bodyError, changeType } from '../lib/questionTypes';
import Toast from '../components/Toast';
import { usePageTitle } from '../hooks/usePageTitle';
import { useAuth } from '../contexts/AuthContext';
import { canChangeAccess, canEditTest } from '../lib/permissions';
import MathText, { needsPreview } from '../components/MathText';

const UNDO_MS = 7000;
const errorText = (err: any, fallback: string): string => err.response?.data?.error || fallback;

export default function EditTest() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [test, setTest] = useState<Test | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [pending, setPending] = useState<PendingQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaError, setMetaError] = useState('');
  const [notice, setNotice] = useState('');
  const [adding, setAdding] = useState(false);
  usePageTitle(test && `Редактор: ${test.title}`);
  const [meta, setMeta] = useState({ title: '', university: '', access_type: 'public' });
  const [tokenUsage, setTokenUsage] = useState<{
    has_logs: boolean;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cost_usd: number;
    cost_kzt: number;
    by_model?: {
      luna: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
      sol: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
    } | null;
  } | null>(null);

  useEffect(() => {
    const fetch = async () => {
      try {
        const [testRes, pendRes, tokenRes] = await Promise.allSettled([
          api.get(`/tests/${id}`),
          api.get(`/tests/${id}/pending`),
          api.get(`/tests/${id}/token-usage`),
        ]);
        if (testRes.status === 'fulfilled') {
          const { data } = testRes.value;
          if (!canEditTest(data.test, user)) {
            navigate(`/tests/${id}`);
            return;
          }
          setTest(data.test);
          setMeta({
            title: data.test.title,
            university: data.test.university,
            access_type: data.test.access_type,
          });
          setQuestions(data.questions);
        } else {
          setError(errorText(testRes.reason, 'Не удалось загрузить тест'));
        }
        if (pendRes.status === 'fulfilled') {
          setPending(pendRes.value.data.pending);
        }
        if (tokenRes.status === 'fulfilled' && tokenRes.value.data.has_logs) {
          setTokenUsage(tokenRes.value.data);
        }
      } catch {
        setError('Не удалось загрузить тест');
      } finally {
        setLoading(false);
      }
    };
    fetch();
  }, [id, user, navigate]);

  const saveMeta = async () => {
    setSavingMeta(true);
    setMetaError('');
    try {
      await api.put(`/tests/${id}`, meta);
      setTest((t) => t ? { ...t, ...meta } as Test : t);
    } catch (err: any) {
      setMetaError(errorText(err, 'Не удалось сохранить. Попробуйте ещё раз.'));
    } finally {
      setSavingMeta(false);
    }
  };

  // A deleted question is only hidden at first, so «Отменить» brings it back whole (its place, its
  // statistics, unsaved edits). The server is told after a pause, or on leaving the page.
  const [removedId, setRemovedId] = useState<number | null>(null);
  const removing = useRef<{ id: number; timer: ReturnType<typeof setTimeout> } | null>(null);

  const finishRemoval = useCallback(async () => {
    const r = removing.current;
    if (!r) return;
    removing.current = null;
    clearTimeout(r.timer);
    try {
      await api.delete(`/tests/${id}/questions/${r.id}`);
      setQuestions((qs) => qs.filter((q) => q.id !== r.id));
    } catch (err: any) {
      setNotice(errorText(err, 'Не удалось удалить вопрос. Он остался в тесте.'));
    }
    setRemovedId((cur) => (cur === r.id ? null : cur));
  }, [id]);

  const deleteQuestion = (qId: number) => {
    finishRemoval();
    setNotice('');
    setRemovedId(qId);
    removing.current = { id: qId, timer: setTimeout(finishRemoval, UNDO_MS) };
  };

  const undoRemoval = () => {
    if (removing.current) clearTimeout(removing.current.timer);
    removing.current = null;
    setRemovedId(null);
  };

  useEffect(() => {
    // Closing the tab: a normal request would be cut off.
    const onExit = () => {
      const r = removing.current;
      if (!r) return;
      removing.current = null;
      clearTimeout(r.timer);
      fetch(`/api/tests/${id}/questions/${r.id}`, {
        method: 'DELETE', keepalive: true, headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      }).catch(() => { /* the question stays */ });
    };
    window.addEventListener('pagehide', onExit);
    return () => {
      window.removeEventListener('pagehide', onExit);
      finishRemoval();
    };
  }, [id, finishRemoval]);

  // Let the removal finish first, or the test page may still show the question.
  const toTest = async (e: React.MouseEvent) => {
    if (!removing.current || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    await finishRemoval();
    navigate(`/tests/${id}`);
  };

  /**
   * Returns the question as the server stored it (without empty options).
   * Throws when the save fails: the question shows the error and stays marked as changed.
   */
  const saveQuestion = async (q: Question): Promise<Question> => {
    const { data } = await api.put(`/tests/${id}/questions/${q.id}`, {
      type: q.type,
      text: q.text,
      options: q.options,
      correct_answers: q.correct_answers,
    });
    return { ...q, ...data.question };
  };

  const addQuestion = async () => {
    setAdding(true);
    setNotice('');
    try {
      const { data } = await api.post(`/tests/${id}/questions`, {
        text: 'Новый вопрос',
        options: ['Вариант А', 'Вариант Б', 'Вариант В', 'Вариант Г'],
        correct_answers: [0],
      });
      setQuestions((qs) => [
        ...qs,
        { id: data.id, test_id: Number(id), type: 'single', text: 'Новый вопрос', options: ['Вариант А', 'Вариант Б', 'Вариант В', 'Вариант Г'], correct_answers: [0], order_num: qs.length },
      ]);
    } catch (err: any) {
      setNotice(errorText(err, 'Не удалось добавить вопрос. Попробуйте ещё раз.'));
    } finally {
      setAdding(false);
    }
  };

  const resolvePending = async (pq: PendingQuestion, body: QuestionBody) => {
    try {
      await api.post(`/tests/${id}/pending/${pq.id}`, body);
      setPending((p) => p.filter((x) => x.id !== pq.id));
      const { data } = await api.get(`/tests/${id}`);
      setQuestions(data.questions);
    } catch (err: any) {
      setNotice(errorText(err, 'Не удалось сохранить ответ'));
    }
  };

  const skipPending = async (pqId: number) => {
    try {
      await api.delete(`/tests/${id}/pending/${pqId}`);
      setPending((p) => p.filter((x) => x.id !== pqId));
    } catch (err: any) {
      setNotice(errorText(err, 'Не удалось пропустить вопрос'));
    }
  };

  const shown = questions.filter((q) => q.id !== removedId);
  const numberOf = new Map(shown.map((q, i) => [q.id, i]));

  if (loading) return <LoadingSpinner label="Загрузка..." />;
  if (error || !test) return <div className="screen-in max-w-xl mx-auto px-4 py-16 text-center"><p className="text-atlas-danger">{error}</p></div>;

  return (
    <div className="screen-in w-full max-w-3xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between gap-3 mb-6">
        <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink">Редактирование теста</h1>
        <Link to={`/tests/${id}`} onClick={toTest} className="btn-secondary btn-sm shrink-0">← К тесту</Link>
      </div>

      {/* Meta */}
      <div className="card p-5 mb-6">
        <h2 className="font-semibold mb-4">Параметры теста</h2>
        <div className="space-y-3">
          <input className="input" placeholder="Название" value={meta.title} onChange={(e) => setMeta((m) => ({ ...m, title: e.target.value }))} />
          <UniversityField value={meta.university} onChange={(university) => setMeta((m) => ({ ...m, university }))} />
          {canChangeAccess(test, user) && (
            <select className="input" value={meta.access_type} onChange={(e) => setMeta((m) => ({ ...m, access_type: e.target.value }))}>
              <option value="public">Публичный</option>
              <option value="private">Приватный (по ссылке)</option>
            </select>
          )}
          {metaError && <div role="alert" className="alert-error">{metaError}</div>}
          <button onClick={saveMeta} disabled={savingMeta} className="btn-primary btn-sm">
            <Save size={14} />
            {savingMeta ? 'Сохранение...' : 'Сохранить параметры'}
          </button>
        </div>
      </div>

      {/* Pending questions */}
      {pending.length > 0 && (
        <div className="card p-5 mb-6 border-atlas-accent-line bg-atlas-accent-soft">
          <div className="flex items-center gap-2 mb-4">
            <AlertCircle size={18} className="text-atlas-accent" />
            <h2 className="font-semibold text-atlas-accent">Вопросы для проверки ({pending.length})</h2>
          </div>
          <p className="text-sm text-atlas-accent mb-4">ИИ не смог с уверенностью определить правильные ответы. Укажите их вручную.</p>
          <div className="space-y-4">
            {pending.map((pq) => (
              <PendingQuestionReview key={pq.id} pq={pq} onResolve={resolvePending} onSkip={skipPending} />
            ))}
          </div>
        </div>
      )}

      {/* Token usage */}
      {tokenUsage && (
        <div className="card p-5 mb-6 border-atlas-info-soft bg-atlas-info-soft">
          <h2 className="font-semibold text-atlas-info mb-3">Использование ИИ (GPT-6 Luna · GPT-6.2 Sol)</h2>
          {tokenUsage.total_tokens > 0 ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                <div className="bg-atlas-surface rounded-lg p-3 text-center border border-atlas-info-soft">
                  <p className="text-xs text-atlas-ink-3 mb-1">Входящие токены</p>
                  <p className="font-bold text-atlas-ink">{tokenUsage.prompt_tokens.toLocaleString()}</p>
                </div>
                <div className="bg-atlas-surface rounded-lg p-3 text-center border border-atlas-info-soft">
                  <p className="text-xs text-atlas-ink-3 mb-1">Исходящие токены</p>
                  <p className="font-bold text-atlas-ink">{tokenUsage.completion_tokens.toLocaleString()}</p>
                </div>
                <div className="bg-atlas-surface rounded-lg p-3 text-center border border-atlas-info-soft">
                  <p className="text-xs text-atlas-ink-3 mb-1">Всего токенов</p>
                  <p className="font-bold text-atlas-info">{tokenUsage.total_tokens.toLocaleString()}</p>
                </div>
              </div>
              {tokenUsage.by_model && (
                <div className="flex flex-wrap gap-2 mb-3 text-xs">
                  <span className="bg-atlas-surface border border-atlas-info-soft rounded-lg px-3 py-1.5 text-atlas-ink-2">
                    Luna (структура): <strong>{tokenUsage.by_model.luna.total_tokens.toLocaleString()}</strong> ток.
                  </span>
                  {tokenUsage.by_model.sol.total_tokens > 0 && (
                    <span className="bg-atlas-surface border border-atlas-info-soft rounded-lg px-3 py-1.5 text-atlas-ink-2">
                      Sol (ответы): <strong>{tokenUsage.by_model.sol.total_tokens.toLocaleString()}</strong> ток.
                    </span>
                  )}
                </div>
              )}
              <div className="bg-atlas-surface rounded-lg px-4 py-2 border border-atlas-info-soft text-sm flex flex-wrap gap-1">
                <span className="text-atlas-ink-3">Стоимость:</span>
                <span className="font-semibold text-atlas-ink">${tokenUsage.cost_usd.toFixed(6)}</span>
                <span className="text-atlas-ink-3">·</span>
                <span className="font-semibold text-atlas-ink">{tokenUsage.cost_kzt.toFixed(4)} ₸</span>
              </div>
            </>
          ) : (
            <p className="text-sm text-atlas-info">Тест был загружен до добавления трекинга токенов — данные недоступны для старых тестов.</p>
          )}
        </div>
      )}

      {/* Questions */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold">Вопросы ({shown.length})</h2>
        <button onClick={addQuestion} disabled={adding} className="btn-primary btn-sm">
          <Plus size={14} />
          Добавить вопрос
        </button>
      </div>

      <div className="space-y-3">
        {questions.map((q) => (
          <EditableQuestion
            key={q.id}
            index={numberOf.get(q.id) ?? 0}
            hidden={q.id === removedId}
            question={q}
            onSave={saveQuestion}
            onDelete={() => deleteQuestion(q.id)}
          />
        ))}
      </div>

      {shown.length === 0 && pending.length === 0 && (
        <div className="card p-8 text-center text-atlas-ink-3">
          <p>Нет вопросов. Нажмите «Добавить вопрос».</p>
        </div>
      )}

      {notice ? (
        <Toast tone="error" text={notice} onClose={() => setNotice('')} />
      ) : removedId !== null && (
        <Toast text="Вопрос удалён." action={{ label: 'Отменить', onClick: undoRemoval }} />
      )}
    </div>
  );
}

function EditableQuestion({ index, hidden, question, onSave, onDelete }: {
  index: number;
  /** Deleted, but «Отменить» is still offered: keeps its unsaved edits. */
  hidden: boolean;
  question: Question;
  onSave: (q: Question) => Promise<Question>;
  onDelete: () => void;
}) {
  const [q, setQ] = useState(question);
  const [expanded, setExpanded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const latest = useRef(q);
  latest.current = q;
  const beforeType = useRef<QuestionBody>();

  const update = (changes: Partial<Question>) => {
    setQ((prev) => ({ ...prev, ...changes }));
    setDirty(true);
  };

  const setType = (type: QuestionType) => {
    const next = changeType(q, type, beforeType.current);
    if ((type === 'text') !== (q.type === 'text')) {
      beforeType.current = { type: q.type, options: q.options, correct_answers: q.correct_answers };
    }
    update(next);
  };

  const handleSave = async () => {
    const problem = bodyError(q);
    if (problem) { setSaveError(problem); setExpanded(true); return; }
    setSaving(true);
    setSaveError('');
    try {
      const saved = await onSave(q);
      // Typed something more while it was saving: still not saved.
      if (latest.current === q) {
        setQ(saved);
        setDirty(false);
      }
    } catch (err: any) {
      setSaveError(errorText(err, 'Не удалось сохранить. Правки на месте, повторите.'));
    } finally {
      setSaving(false);
    }
  };

  const toggleCorrect = (oi: number) => {
    if (q.type === 'single') {
      update({ correct_answers: [oi] });
    } else {
      const ca = q.correct_answers.includes(oi)
        ? q.correct_answers.filter((x) => x !== oi)
        : [...q.correct_answers, oi];
      update({ correct_answers: ca.length ? ca : [oi] });
    }
  };

  if (hidden) return null;

  return (
    <div className={`card p-4 ${dirty ? 'ring-2 ring-atlas-accent-line' : ''}`}>
      <div className="flex items-start gap-2">
        <span className="bg-atlas-surface-2 text-atlas-ink-2 text-xs font-bold rounded-full w-6 h-6 flex items-center justify-center shrink-0">{index + 1}</span>
        <textarea
          className="input text-sm resize-none flex-1"
          rows={2}
          value={q.text}
          onChange={(e) => update({ text: e.target.value })}
        />
        <div className="flex gap-1 shrink-0">
          <button onClick={() => setExpanded(!expanded)} className="p-1 text-atlas-ink-3 hover:text-atlas-ink-2">
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
          <button onClick={onDelete} className="p-1 text-atlas-danger hover:text-atlas-danger">
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      {needsPreview([q.text, ...q.options].join(' ')) && (
        <div className="mt-3 sm:ml-8 rounded-lg bg-atlas-surface-2 px-3 py-2 text-sm text-atlas-ink break-words">
          <div className="text-[12.5px] text-atlas-ink-2 mb-1">Так увидят студенты</div>
          <div className="whitespace-pre-line"><MathText text={q.text} /></div>
          {expanded && q.options.filter((o) => o.trim()).map((o, i) => <div key={i} className="mt-1">• <MathText text={o} pictures="inline" /></div>)}
        </div>
      )}

      {expanded && (
        <div className="mt-3 sm:pl-8 space-y-2">
          <QuestionTypeSelect value={q.type} onChange={setType} />
          {q.type === 'text' ? (
            <AcceptedAnswers value={q.options} onChange={(answers) => update(acceptedBody(answers))} />
          ) : <>
          {q.options.map((opt, oi) => (
            <div key={oi} className="flex items-center gap-2">
              <button
                onClick={() => toggleCorrect(oi)}
                className={`w-5 h-5 rounded${q.type === 'single' ? '-full' : ''} border-2 flex items-center justify-center shrink-0 transition-colors ${
                  q.correct_answers.includes(oi) ? 'bg-atlas-success border-atlas-success text-white' : 'border-atlas-border-strong'
                }`}
              >
                {q.correct_answers.includes(oi) && <CheckCircle size={12} />}
              </button>
              <input
                className="input text-sm py-1"
                value={opt}
                onChange={(e) => {
                  const opts = [...q.options];
                  opts[oi] = e.target.value;
                  update({ options: opts });
                }}
              />
              {q.options.length > 2 && (
                <button onClick={() => {
                  const opts = q.options.filter((_, i) => i !== oi);
                  const ca = q.correct_answers.filter((ca) => ca !== oi).map((ca) => ca > oi ? ca - 1 : ca);
                  update({ options: opts, correct_answers: ca.length ? ca : [0] });
                }} className="text-atlas-ink-3 hover:text-atlas-danger">
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          <div className="flex gap-2 pt-1">
            {q.options.length < 8 && (
              <button onClick={() => update({ options: [...q.options, ''] })} className="text-xs text-atlas-accent hover:underline">
                + Добавить вариант
              </button>
            )}
          </div>
          </>}
        </div>
      )}

      {dirty && (
        <div className="mt-3 flex items-center justify-end gap-3">
          {saveError && <span role="alert" className="flex-1 pl-8 text-[13px] text-atlas-danger">{saveError}</span>}
          <button onClick={handleSave} disabled={saving} className="btn-primary btn-sm max-sm:min-h-[44px] max-sm:px-4">
            <Save size={13} />
            {saving ? 'Сохранение...' : 'Сохранить'}
          </button>
        </div>
      )}
    </div>
  );
}

function PendingQuestionReview({ pq, onResolve, onSkip }: {
  pq: PendingQuestion;
  onResolve: (pq: PendingQuestion, body: QuestionBody) => Promise<void>;
  onSkip: (id: number) => Promise<void>;
}) {
  const [body, setBody] = useState<QuestionBody>(
    pq.type === 'text' ? { type: 'text', ...acceptedBody(pq.options) } : { type: pq.type, options: pq.options, correct_answers: [] },
  );
  const beforeType = useRef<QuestionBody>();
  const selected = body.correct_answers;
  const ready = bodyError(body) === null;
  const [busy, setBusy] = useState(false);

  const toggle = (oi: number) => {
    setBody((b) => ({
      ...b,
      correct_answers: b.type === 'single' ? [oi]
        : b.correct_answers.includes(oi) ? b.correct_answers.filter((x) => x !== oi) : [...b.correct_answers, oi],
    }));
  };

  const setType = (type: QuestionType) => {
    if ((type === 'text') !== (body.type === 'text')) beforeType.current = body;
    setBody(changeType(body, type, beforeType.current));
  };

  const handleResolve = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try { await onResolve(pq, body); } finally { setBusy(false); }
  };

  const handleSkip = async () => {
    if (busy) return;
    setBusy(true);
    try { await onSkip(pq.id); } finally { setBusy(false); }
  };

  return (
    <div className="bg-atlas-surface rounded-lg p-4 border border-atlas-accent-line">
      <p className="font-medium text-sm text-atlas-ink mb-3 whitespace-pre-line break-words"><MathText text={pq.text} /></p>
      <p className="text-xs text-atlas-ink-3 mb-2">Уверенность ИИ: {Math.round(pq.confidence)}%</p>
      <div className="mb-2"><QuestionTypeSelect value={body.type} onChange={setType} disabled={busy} /></div>
      <div className="space-y-1.5 mb-3">
        {body.type === 'text' ? (
          <AcceptedAnswers value={body.options} onChange={(answers) => setBody({ type: 'text', ...acceptedBody(answers) })} disabled={busy} />
        ) : body.options.map((opt, oi) => (
          <button
            key={oi}
            onClick={() => toggle(oi)}
            disabled={busy}
            className={`w-full text-left text-sm px-3 py-2 rounded border transition-colors ${
              selected.includes(oi)
                ? 'border-atlas-accent bg-atlas-accent-soft'
                : 'border-atlas-border hover:border-atlas-accent-line'
            }`}
          >
            <MathText text={opt} pictures="inline" />
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <button onClick={handleSkip} disabled={busy} className="btn-secondary btn-sm text-xs">Пропустить</button>
        <button
          onClick={handleResolve}
          disabled={!ready || busy}
          className="btn-primary btn-sm text-xs"
        >
          Подтвердить ответ
        </button>
      </div>
    </div>
  );
}
