import { useState, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  Upload, Plus, Trash2, AlertTriangle, CheckCircle,
  Loader2, ChevronDown, ChevronUp, X, Lock, PencilLine
} from 'lucide-react';
import api from '../api/client';
import UniversityField from '../components/UniversityField';
import AcceptedAnswers from '../components/AcceptedAnswers';
import QuestionTypeSelect from '../components/QuestionTypeSelect';
import { type QuestionBody, acceptedBody, bodyError, changeType, TEST_TYPES } from '../lib/questionTypes';
import type { DocMode, QuestionType, Test, UploadFileReport, UploadJob } from '../types';
import UploadFilePicker, { type PickedFile, MAX_TOTAL_SIZE } from '../components/UploadFilePicker';
import { UploadProcessing, UploadDone, UploadFailed, type ClientPhase, type DisplayFile } from '../components/UploadProgress';
import { plural } from '../components/ExamCountPicker';
import { useAuth } from '../contexts/AuthContext';
import { authUrl } from '../lib/returnTo';

interface QuestionForm extends QuestionBody {
  text: string;
}

const emptyQuestion = (type: QuestionType = 'single'): QuestionForm => ({
  type,
  text: '',
  ...(type === 'text' ? acceptedBody(['']) : { options: ['', '', '', ''], correct_answers: [0] }),
});

interface Meta { title: string; university: string; access_type: string; question_type: Test['question_type'] }
// For files the default is «Гибрид»: the AI finds the type of every question.
const emptyMeta = (title = '', question_type: Meta['question_type'] = 'mixed'): Meta =>
  ({ title, university: '', access_type: 'public', question_type });

/** Manual test in progress, kept in this browser until it is saved or dropped. */
interface Draft { meta: Meta; questions: QuestionForm[] }
const draftKey = (userId: number) => `atlas_manual_draft:${userId}`;

function loadDraft(userId: number | undefined): Draft | null {
  if (!userId) return null;
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(userId)) || 'null');
    if (!d || !d.meta || !Array.isArray(d.questions) || !d.questions.length) return null;
    // Drafts from before each question had its own type
    return { ...d, questions: d.questions.map((q: QuestionForm) => ({ ...q, type: q.type ?? d.meta.question_type })) };
  } catch { return null; }
}

const hasText = (d: Draft) =>
  !!d.meta.title.trim() || d.questions.some((q) => q.text.trim() || q.options.some((o) => o.trim()));

/** «Анатомия_раздел-3.pdf» → «Анатомия раздел-3» */
function titleFromFile(name: string) {
  const t = name.replace(/\.[^.]+$/, '').replace(/[_\s]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

type Step = 'upload' | 'manual' | 'processing' | 'confirm' | 'done' | 'failed';

const JOB_STORAGE_KEY = 'atlas_upload_job';
const POLL_MS = 1500;

const savedJob = (): { id: string; title: string } | null => {
  try { return JSON.parse(sessionStorage.getItem(JOB_STORAGE_KEY) || 'null'); } catch { return null; }
};

export default function CreateTest() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();

  const resumeJob = useRef(savedJob());
  const [step, setStep] = useState<Step>(
    resumeJob.current ? 'processing' : params.get('manual') === '1' ? 'manual' : 'upload',
  );

  // The draft is opened right away on /create?manual=1 (reload, Back), otherwise it is offered.
  const [draft, setDraft] = useState<Draft | null>(() => loadDraft(user?.id));
  const opened = step === 'manual' ? draft : null;
  const [meta, setMeta] = useState<Meta>(() => opened?.meta ?? emptyMeta(resumeJob.current?.title, step === 'manual' ? 'single' : 'mixed'));
  // The title follows the file name until the person writes their own.
  const ownTitle = useRef(false);
  const [docMode, setDocMode] = useState<DocMode>('with_answers');
  const [picked, setPicked] = useState<PickedFile[]>([]);
  const [questions, setQuestions] = useState<QuestionForm[]>(() => opened?.questions ?? [emptyQuestion()]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Upload / background job state
  const [phase, setPhase] = useState<ClientPhase>(resumeJob.current ? 'job' : 'uploading');
  const [uploadPct, setUploadPct] = useState(0);
  const [jobId, setJobId] = useState<string | null>(resumeJob.current?.id || null);
  const [job, setJob] = useState<UploadJob | null>(null);
  const [skipped, setSkipped] = useState<{ name: string; error: string }[]>([]);
  const [connectionLost, setConnectionLost] = useState(false);
  const [confirmFiles, setConfirmFiles] = useState<UploadFileReport[]>([]);
  const [setDuplicate, setSetDuplicate] = useState<{ id: number; title: string } | null>(null);
  const [failure, setFailure] = useState<{ error: string; files: DisplayFile[] } | null>(null);

  const changeMeta = (changes: Partial<Meta>) => {
    if (changes.title !== undefined) ownTitle.current = changes.title.trim() !== '';
    setMeta((m) => ({ ...m, ...changes }));
  };

  const changePicked = (next: PickedFile[]) => {
    setPicked(next);
    if (!ownTitle.current) setMeta((m) => ({ ...m, title: next.length ? titleFromFile(next[0].file.name) : '' }));
  };

  // --- Manual creation: draft in the browser ---
  const openManual = () => {
    setError('');
    setMeta(draft?.meta ?? emptyMeta('', 'single'));
    setQuestions(draft?.questions ?? [emptyQuestion()]);
    setStep('manual');
    setParams({ manual: '1' }, { replace: true });
  };
  const closeManual = () => {
    setError('');
    setDraft(loadDraft(user?.id));
    setMeta(emptyMeta());
    ownTitle.current = false;
    setStep('upload');
    setParams({}, { replace: true });
  };
  const dropDraft = () => {
    if (user) localStorage.removeItem(draftKey(user.id));
    setDraft(null);
  };

  const userId = user?.id;
  const manualFilled = step === 'manual' && hasText({ meta, questions });
  const savedManually = useRef(false);
  const [draftKept, setDraftKept] = useState(true);
  useEffect(() => {
    if (step !== 'manual' || !userId || savedManually.current) return;
    try {
      if (manualFilled) localStorage.setItem(draftKey(userId), JSON.stringify({ meta, questions }));
      else localStorage.removeItem(draftKey(userId));
      setDraftKept(true);
    } catch { setDraftKept(false); }
  }, [step, userId, meta, questions, manualFilled]);

  // Closing or reloading the tab in the middle of manual creation asks first.
  useEffect(() => {
    if (!manualFilled) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (savedManually.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [manualFilled]);

  const totalSize = picked.reduce((s, p) => s + p.file.size, 0);

  // --- Upload & background processing ---
  const resetJob = () => {
    sessionStorage.removeItem(JOB_STORAGE_KEY);
    setJobId(null);
    setJob(null);
    setConnectionLost(false);
  };

  const handleUpload = async (force = false) => {
    if (picked.length === 0) { setError('Выберите хотя бы один файл'); return; }
    if (!meta.title.trim()) { setError('Введите название теста'); return; }
    if (totalSize > MAX_TOTAL_SIZE) { setError('Все файлы вместе должны быть не больше 100 MB'); return; }
    setError('');
    resetJob();
    setSkipped([]);
    setFailure(null);
    setUploadPct(0);
    setPhase('uploading');
    setStep('processing');

    const formData = new FormData();
    picked.forEach((p) => formData.append('files', p.file));
    formData.append('doc_modes', JSON.stringify(picked.map((p) => p.doc_mode)));
    formData.append('title', meta.title);
    formData.append('university', meta.university);
    formData.append('access_type', meta.access_type);
    formData.append('question_type', meta.question_type);
    if (force) formData.append('force', 'true');

    try {
      const { data } = await api.post('/tests/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (e) => {
          const pct = e.total ? e.loaded / e.total : 0;
          setUploadPct(pct);
          if (pct >= 0.999) setPhase('reading');
        },
      });

      if (data.needs_confirmation) {
        setConfirmFiles(data.files);
        setSetDuplicate(data.set_duplicate || null);
        setStep('confirm');
        return;
      }

      const newJob: UploadJob = data.job;
      sessionStorage.setItem(JOB_STORAGE_KEY, JSON.stringify({ id: newJob.id, title: meta.title }));
      setSkipped(data.skipped || []);
      setJob(newJob);
      setJobId(newJob.id);
      setPhase('job');
    } catch (err: any) {
      const reports: UploadFileReport[] = err.response?.data?.files || [];
      setFailure({
        error: err.response?.data?.error || 'Не удалось отправить файлы. Проверьте соединение.',
        files: reports.map((r) => ({ name: r.name, size: r.size, doc_mode: r.doc_mode, status: r.error ? 'error' : 'done', error: r.error })),
      });
      setStep('failed');
    }
  };

  // Poll the background job until it finishes
  useEffect(() => {
    if (!jobId || step !== 'processing') return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const poll = async () => {
      try {
        const { data } = await api.get<{ job: UploadJob }>(`/tests/upload-jobs/${jobId}`);
        if (cancelled) return;
        setConnectionLost(false);
        setJob(data.job);
        if (!meta.title) setMeta((m) => ({ ...m, title: data.job.title }));
        if (data.job.status === 'done') {
          sessionStorage.removeItem(JOB_STORAGE_KEY);
          setTimeout(() => !cancelled && setStep('done'), 700);
          return;
        }
        if (data.job.status === 'error') {
          sessionStorage.removeItem(JOB_STORAGE_KEY);
          setFailure({
            error: data.job.error || 'Ошибка обработки файлов',
            files: data.job.files.map((f) => ({ ...f })),
          });
          setStep('failed');
          return;
        }
      } catch (err: any) {
        if (cancelled) return;
        if (err.response?.status === 404) {
          sessionStorage.removeItem(JOB_STORAGE_KEY);
          setFailure({ error: err.response.data?.error || 'Задача не найдена', files: [] });
          setStep('failed');
          return;
        }
        setConnectionLost(true);
      }
      timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, step]);

  const displayFiles: DisplayFile[] = job
    ? [
        ...job.files,
        ...skipped.map((s) => ({ name: s.name, size: 0, doc_mode: 'with_answers' as DocMode, status: 'error' as const, error: s.error })),
      ]
    : picked.map((p) => ({
        name: p.file.name,
        size: p.file.size,
        doc_mode: p.doc_mode,
        status: phase === 'uploading' ? 'uploading' : 'reading',
      }));

  // --- Manual questions ---
  // One type for the whole test: every question takes it over. What was entered with (or without)
  // options before is kept, so switching back brings it back.
  const bodiesBefore = useRef(new Map<number, QuestionBody>());
  const changeQuestionType = (qi: number, type: QuestionType) => {
    const { text, ...body } = questions[qi];
    const next = changeType(body, type, bodiesBefore.current.get(qi));
    if ((type === 'text') !== (body.type === 'text')) bodiesBefore.current.set(qi, body);
    return { text, ...next };
  };
  const changeManualMeta = (changes: Partial<Meta>) => {
    changeMeta(changes);
    const type = changes.question_type;
    if (type && type !== 'mixed') setQuestions(questions.map((_, i) => changeQuestionType(i, type)));
  };

  // The next question starts with the type of the previous one
  const addQuestion = () => setQuestions((q) => [...q, emptyQuestion(q[q.length - 1]?.type)]);
  const removeQuestion = (i: number) => {
    bodiesBefore.current.clear(); // kept by position
    setQuestions((q) => q.filter((_, idx) => idx !== i));
  };

  const setQField = (i: number, k: keyof QuestionForm, v: any) =>
    setQuestions((qs) => qs.map((q, idx) => (idx === i ? { ...q, [k]: v } : q)));

  const setOption = (qi: number, oi: number, v: string) =>
    setQuestions((qs) =>
      qs.map((q, idx) =>
        idx === qi ? { ...q, options: q.options.map((o, oidx) => (oidx === oi ? v : o)) } : q
      )
    );

  const toggleCorrect = (qi: number, oi: number) =>
    setQuestions((qs) =>
      qs.map((q, idx) => {
        if (idx !== qi) return q;
        if (q.type === 'single') return { ...q, correct_answers: [oi] };
        const ca = q.correct_answers.includes(oi)
          ? q.correct_answers.filter((x) => x !== oi)
          : [...q.correct_answers, oi];
        return { ...q, correct_answers: ca.length ? ca : [oi] };
      })
    );

  const handleSaveManual = async () => {
    if (!meta.title.trim()) { setError('Введите название теста'); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const started = questions.filter((q) => q.text.trim() || q.options.some((o) => o.trim()));
    if (started.length === 0) { setError('Добавьте хотя бы один вопрос'); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const broken = started.find((q) => !q.text.trim() || bodyError(q));
    if (broken) {
      setError(`Вопрос ${questions.indexOf(broken) + 1}: ${broken.text.trim() ? bodyError(broken) : 'Введите текст вопроса'}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data } = await api.post('/tests', { ...meta, questions: started });
      savedManually.current = true;
      dropDraft();
      navigate(`/tests/${data.id}`);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  };

  // ===== RENDER =====

  // Auth wall
  if (!user) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center px-4">
        <div className="max-w-md w-full text-center">
          <div className="card p-8">
            <div className="w-16 h-16 bg-atlas-accent-soft rounded-full flex items-center justify-center mx-auto mb-5">
              <Lock size={32} className="text-atlas-accent" />
            </div>
            <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink mb-2">
              Только для зарегистрированных
            </h1>
            <p className="text-atlas-ink-3 text-sm mb-6 leading-relaxed">
              Создавать тесты с помощью ИИ могут только зарегистрированные пользователи.
              Регистрация бесплатна и занимает меньше минуты.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <Link to={authUrl('/create', 'register')} className="btn-primary flex-1 justify-center">Зарегистрироваться</Link>
              <Link to={authUrl('/create')} className="btn-secondary flex-1 justify-center">Войти</Link>
            </div>
          </div>
          <p className="text-sm text-atlas-ink-3 mt-4">
            Хотите сначала посмотреть?{' '}
            <Link to="/" className="text-atlas-accent hover:underline">Открыть каталог тестов</Link>
          </p>
        </div>
      </div>
    );
  }


  if (step === 'upload') {
    return (
      <div className="screen-in w-full max-w-xl mx-auto px-4 py-8">
        <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink mb-5">Создание теста</h1>

        {error && <div role="alert" className="alert-error mb-4 up-fade-in">{error}</div>}

        <UploadFilePicker picked={picked} onChange={changePicked} docMode={docMode} onDocModeChange={setDocMode} onError={setError} />

        {picked.length > 0 ? (
          <form
            className="mt-6 up-fade-in"
            onSubmit={(e) => { e.preventDefault(); handleUpload(); }}
          >
            <MetaFields meta={meta} onChange={changeMeta} mixedHint="Все три типа в одном тесте. У каждого вопроса тип определит ИИ." />
            <button type="submit" disabled={totalSize > MAX_TOTAL_SIZE} className="btn-primary w-full justify-center min-h-[48px] mt-5">
              <Upload size={16} />
              {picked.length > 1 ? `Обработать ${picked.length} ${plural(picked.length, 'файл', 'файла', 'файлов')} с ИИ` : 'Обработать с ИИ'}
            </button>
          </form>
        ) : draft ? (
          <DraftCard draft={draft} onOpen={openManual} onDrop={dropDraft} />
        ) : (
          <button type="button" onClick={openManual} className="btn-ghost w-full justify-center min-h-[48px] mt-4 text-[14px]">
            <PencilLine size={15} /> Составить вручную
          </button>
        )}
      </div>
    );
  }

  if (step === 'processing') {
    return (
      <UploadProcessing
        title={meta.title}
        phase={phase}
        uploadPct={uploadPct}
        job={job}
        files={displayFiles}
        connectionLost={connectionLost}
      />
    );
  }

  if (step === 'done' && job?.result) {
    const testId = job.result.test_id;
    return (
      <UploadDone
        job={job}
        onOpen={() => navigate(`/tests/${testId}`)}
        onReview={() => navigate(`/tests/${testId}/edit`)}
      />
    );
  }

  if (step === 'failed' && failure) {
    return <UploadFailed error={failure.error} files={failure.files} onBack={() => { resetJob(); setStep('upload'); }} />;
  }

  if (step === 'confirm') {
    const withNotes = confirmFiles.filter((f) => f.warnings.length > 0 || f.duplicate || f.error);
    const hasImages = confirmFiles.some((f) => f.warnings.length > 0);
    return (
      <div className="screen-in w-full max-w-xl mx-auto px-4 py-8">
        <div className="card p-6">
          <div className="flex items-start gap-3 mb-4">
            <AlertTriangle size={24} className="text-atlas-accent shrink-0 mt-0.5 up-pop" />
            <div>
              <h2 className="font-semibold text-lg">Проверьте перед обработкой</h2>
              <p className="text-atlas-ink-3 text-sm mt-1">В некоторых файлах есть то, о чём стоит знать.</p>
            </div>
          </div>

          {setDuplicate && (
            <div className="alert-warning mb-3 text-sm up-row-in">
              Тест из этих же файлов уже есть:{' '}
              <Link to={`/tests/${setDuplicate.id}`} className="link font-medium">{setDuplicate.title}</Link>
            </div>
          )}

          <ul className="space-y-2 mb-4">
            {withNotes.map((f, i) => (
              <li key={f.name + i} className="rounded-lg border border-atlas-border p-3 up-row-in" style={{ animationDelay: `${i * 60}ms` }}>
                <p className="text-sm font-medium text-atlas-ink truncate">{f.name}</p>
                {f.error && <p className="text-xs text-atlas-danger mt-1">• {f.error} — файл будет пропущен</p>}
                {f.warnings.map((w, wi) => <p key={wi} className="text-xs text-atlas-accent mt-1">• {w}</p>)}
                {f.duplicate && (
                  <p className="text-xs text-atlas-ink-2 mt-1">
                    • Уже есть тест из этого файла:{' '}
                    <Link to={`/tests/${f.duplicate.id}`} className="link">{f.duplicate.title}</Link>
                  </p>
                )}
              </li>
            ))}
          </ul>

          {hasImages && (
            <p className="text-xs text-atlas-ink-3 mb-5">
              Текст с изображений не распознаётся, поэтому часть вопросов может потеряться. Их можно переписать вручную и загрузить отдельным файлом.
            </p>
          )}

          <div className="flex gap-3">
            <button onClick={() => setStep('upload')} className="btn-secondary flex-1 justify-center">
              <X size={16} />
              Отменить
            </button>
            <button onClick={() => handleUpload(true)} className="btn-primary flex-1 justify-center">
              Всё равно продолжить
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Manual step
  return (
    <div className="screen-in w-full max-w-3xl mx-auto px-4 py-8">
      <div className="flex items-start justify-between gap-3 mb-6">
        <div>
          <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink">Тест вручную</h1>
          {manualFilled && (
            <p className={`text-[13px] mt-1 mb-0 ${draftKept ? 'text-atlas-ink-2' : 'text-atlas-danger'}`}>
              {draftKept ? 'Черновик сохранён в этом браузере' : 'Браузер не даёт сохранить черновик: не закрывайте страницу'}
            </p>
          )}
        </div>
        <button onClick={closeManual} className="btn-secondary btn-sm shrink-0">Назад</button>
      </div>

      {error && <div role="alert" className="alert-error mb-4">{error}</div>}

      <div className="card p-5 mb-4">
        <MetaFields meta={meta} onChange={changeManualMeta} mixedHint="Все три типа в одном тесте. Выберите тип у каждого вопроса." />
      </div>

      <div className="space-y-4">
        {questions.map((q, qi) => (
          <QuestionEditor
            key={qi}
            index={qi}
            question={q}
            onTypeChange={meta.question_type === 'mixed'
              ? (type) => setQuestions(questions.map((x, i) => (i === qi ? changeQuestionType(i, type) : x)))
              : undefined}
            onBodyChange={(body) => setQuestions((qs) => qs.map((x, i) => (i === qi ? { ...x, ...body } : x)))}
            onTextChange={(v) => setQField(qi, 'text', v)}
            onOptionChange={(oi, v) => setOption(qi, oi, v)}
            onToggleCorrect={(oi) => toggleCorrect(qi, oi)}
            onAddOption={() => setQField(qi, 'options', [...q.options, ''])}
            onRemoveOption={(oi) => {
              const newOpts = q.options.filter((_, i) => i !== oi);
              const newCA = q.correct_answers
                .filter((ca) => ca !== oi)
                .map((ca) => (ca > oi ? ca - 1 : ca));
              setQField(qi, 'options', newOpts);
              setQField(qi, 'correct_answers', newCA.length ? newCA : [0]);
            }}
            onRemove={questions.length > 1 ? () => removeQuestion(qi) : undefined}
          />
        ))}
      </div>

      <div className="flex gap-3 mt-6">
        <button onClick={addQuestion} className="btn-secondary">
          <Plus size={16} />
          Добавить вопрос
        </button>
        <button onClick={handleSaveManual} disabled={saving} className="btn-primary ml-auto">
          {saving ? <><Loader2 size={16} className="animate-spin" />Сохранение...</> : <><CheckCircle size={16} />Сохранить тест</>}
        </button>
      </div>
    </div>
  );
}

function MetaFields({ meta, onChange, mixedHint }: {
  meta: Meta;
  onChange: (changes: Partial<Meta>) => void;
  mixedHint: string;
}) {
  const label = 'block text-sm font-medium text-atlas-ink-2 mb-1';
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="test-title" className={label}>Название теста</label>
        <input id="test-title" className="input" value={meta.title} onChange={(e) => onChange({ title: e.target.value })} required placeholder="Например: Анатомия, раздел 3" />
      </div>
      <div>
        <label htmlFor="university" className={label}>Университет</label>
        <UniversityField id="university" value={meta.university} onChange={(university) => onChange({ university })} placeholder="Необязательно" />
      </div>
      <div>
        <label htmlFor="test-type" className={label}>Тип вопросов</label>
        <select id="test-type" className="input" value={meta.question_type} onChange={(e) => onChange({ question_type: e.target.value as Meta['question_type'] })}>
          {TEST_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
        {meta.question_type === 'mixed' && (
          <p className="text-[13px] text-atlas-ink-2 mt-1.5 mb-0">{mixedHint}</p>
        )}
      </div>
      <div>
        <label htmlFor="test-access" className={label}>Доступ</label>
        <select id="test-access" className="input" value={meta.access_type} onChange={(e) => onChange({ access_type: e.target.value })}>
          <option value="public">Публичный</option>
          <option value="private">Приватный (по ссылке)</option>
        </select>
      </div>
    </div>
  );
}

function DraftCard({ draft, onOpen, onDrop }: { draft: Draft; onOpen: () => void; onDrop: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const count = draft.questions.filter((q) => q.text.trim()).length;
  return (
    <div className="card p-4 mt-5">
      <div className="text-[15px] font-medium text-atlas-ink">Незаконченный тест: {draft.meta.title.trim() || 'без названия'}</div>
      <div className="mt-0.5 text-[13px] text-atlas-ink-2">{count} {plural(count, 'вопрос', 'вопроса', 'вопросов')} вручную</div>
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        {confirming ? (
          <>
            <span className="text-[13px] text-atlas-ink-2 mr-1">Удалить черновик?</span>
            <button type="button" onClick={onDrop} className="btn-danger btn-sm min-h-[44px]">Удалить</button>
            <button type="button" onClick={() => setConfirming(false)} className="btn-secondary btn-sm min-h-[44px]">Нет</button>
          </>
        ) : (
          <>
            <button type="button" onClick={onOpen} className="btn-secondary min-h-[44px]"><PencilLine size={15} /> Продолжить</button>
            <button type="button" onClick={() => setConfirming(true)} className="btn-ghost min-h-[44px]">Удалить</button>
          </>
        )}
      </div>
    </div>
  );
}

function QuestionEditor({ index, question, onTypeChange, onBodyChange, onTextChange, onOptionChange, onToggleCorrect, onAddOption, onRemoveOption, onRemove }: {
  index: number;
  question: QuestionForm;
  /** Only in a hybrid test: otherwise the type is chosen for all questions at once. */
  onTypeChange?: (type: QuestionType) => void;
  onBodyChange: (body: QuestionBody) => void;
  onTextChange: (v: string) => void;
  onOptionChange: (oi: number, v: string) => void;
  onToggleCorrect: (oi: number) => void;
  onAddOption: () => void;
  onRemoveOption: (oi: number) => void;
  onRemove?: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="bg-atlas-accent-soft text-atlas-accent text-xs font-bold rounded-full w-6 h-6 flex items-center justify-center shrink-0">
            {index + 1}
          </span>
          <textarea
            className="input resize-none text-sm flex-1"
            rows={2}
            placeholder="Текст вопроса..."
            value={question.text}
            onChange={(e) => onTextChange(e.target.value)}
          />
        </div>
        <div className="flex gap-1 shrink-0">
          <button onClick={() => setCollapsed(!collapsed)} className="p-1.5 text-atlas-ink-3 hover:text-atlas-ink-2">
            {collapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          </button>
          {onRemove && (
            <button onClick={onRemove} className="p-1.5 text-atlas-danger hover:text-atlas-danger">
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="space-y-2 sm:pl-8">
          {onTypeChange && <QuestionTypeSelect value={question.type} onChange={onTypeChange} />}
          {question.type === 'text' ? (
            <AcceptedAnswers value={question.options} onChange={(answers) => onBodyChange({ type: 'text', ...acceptedBody(answers) })} />
          ) : <>
          <p className="text-xs text-atlas-ink-3 font-medium">
            {question.type === 'multiple' ? 'Отметьте все правильные ответы:' : 'Отметьте правильный ответ:'}
          </p>
          {question.options.map((opt, oi) => (
            <div key={oi} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleCorrect(oi)}
                className={`w-5 h-5 rounded shrink-0 border-2 flex items-center justify-center transition-colors ${
                  question.correct_answers.includes(oi)
                    ? 'bg-atlas-success border-atlas-success text-white'
                    : 'border-atlas-border-strong hover:border-atlas-success'
                } ${question.type === 'single' ? 'rounded-full' : ''}`}
              >
                {question.correct_answers.includes(oi) && <CheckCircle size={12} />}
              </button>
              <input
                className="input text-sm py-1.5"
                placeholder={`Вариант ${oi + 1}`}
                value={opt}
                onChange={(e) => onOptionChange(oi, e.target.value)}
              />
              {question.options.length > 2 && (
                <button onClick={() => onRemoveOption(oi)} className="text-atlas-ink-3 hover:text-atlas-danger shrink-0">
                  <X size={14} />
                </button>
              )}
            </div>
          ))}
          {question.options.length < 8 && (
            <button onClick={onAddOption} className="text-sm text-atlas-accent hover:underline flex items-center gap-1 pl-7">
              <Plus size={14} />
              Добавить вариант
            </button>
          )}
          </>}
        </div>
      )}
    </div>
  );
}
