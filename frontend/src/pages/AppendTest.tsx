import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, AlertTriangle, ChevronDown, CopyX, FilePlus2, Lock, PlusCircle, Upload, X } from 'lucide-react';
import api from '../api/client';
import type { DocMode, Test, UploadFileReport, UploadJob } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { canEditTest } from '../lib/permissions';
import { usePageTitle } from '../hooks/usePageTitle';
import LoadingSpinner from '../components/LoadingSpinner';
import UploadFilePicker, { type PickedFile, MAX_FILES, MAX_TOTAL_SIZE } from '../components/UploadFilePicker';
import { UploadProcessing, UploadDone, UploadFailed, type ClientPhase, type DisplayFile } from '../components/UploadProgress';
import MathText from '../components/MathText';

type Step = 'upload' | 'confirm' | 'processing' | 'preview' | 'done' | 'failed';

const POLL_MS = 1500;
const jobKey = (testId: string) => `atlas_append_job_${testId}`;

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
const qWord = (n: number) => plural(n, 'вопрос', 'вопроса', 'вопросов');

/** Add questions from one or more files to an existing test (test author or admin). */
export default function AppendTest() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [test, setTest] = useState<Test | null>(null);
  const [loadError, setLoadError] = useState('');

  const resumeId = useRef<string | null>(sessionStorage.getItem(jobKey(id)));
  const [step, setStep] = useState<Step>(resumeId.current ? 'processing' : 'upload');
  const [picked, setPicked] = useState<PickedFile[]>([]);
  const [docMode, setDocMode] = useState<DocMode>('with_answers');
  const [error, setError] = useState('');

  const [phase, setPhase] = useState<ClientPhase>(resumeId.current ? 'job' : 'uploading');
  const [uploadPct, setUploadPct] = useState(0);
  const [jobId, setJobId] = useState<string | null>(resumeId.current);
  const [job, setJob] = useState<UploadJob | null>(null);
  const [skipped, setSkipped] = useState<{ name: string; error: string }[]>([]);
  const [connectionLost, setConnectionLost] = useState(false);
  const [confirmFiles, setConfirmFiles] = useState<UploadFileReport[]>([]);
  const [failure, setFailure] = useState<{ error: string; files: DisplayFile[] } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get(`/tests/${id}`)
      .then(({ data }) => setTest(data.test))
      .catch((err) => setLoadError(err.response?.data?.error || 'Не удалось загрузить тест'));
  }, [id]);

  usePageTitle(test && `Дополнить: ${test.title}`);

  const totalSize = picked.reduce((s, p) => s + p.file.size, 0);

  const forgetJob = () => {
    sessionStorage.removeItem(jobKey(id));
    setJobId(null);
    setJob(null);
    setConnectionLost(false);
  };

  const fail = (message: string, files: DisplayFile[] = []) => {
    sessionStorage.removeItem(jobKey(id));
    setFailure({ error: message, files });
    setStep('failed');
  };

  const handleUpload = async (force = false) => {
    if (picked.length === 0) { setError('Выберите хотя бы один файл'); return; }
    if (totalSize > MAX_TOTAL_SIZE) { setError('Все файлы вместе должны быть не больше 100 MB'); return; }
    setError('');
    forgetJob();
    setSkipped([]);
    setFailure(null);
    setUploadPct(0);
    setPhase('uploading');
    setStep('processing');

    const formData = new FormData();
    picked.forEach((p) => formData.append('files', p.file));
    formData.append('doc_modes', JSON.stringify(picked.map((p) => p.doc_mode)));
    if (force) formData.append('force', 'true');

    try {
      const { data } = await api.post(`/tests/${id}/append-upload`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (e) => {
          const pct = e.total ? e.loaded / e.total : 0;
          setUploadPct(pct);
          if (pct >= 0.999) setPhase('reading');
        },
      });
      if (data.needs_confirmation) {
        setConfirmFiles(data.files);
        setStep('confirm');
        return;
      }
      const newJob: UploadJob = data.job;
      sessionStorage.setItem(jobKey(id), newJob.id);
      setSkipped(data.skipped || []);
      setJob(newJob);
      setJobId(newJob.id);
      setPhase('job');
    } catch (err: any) {
      const reports: UploadFileReport[] = err.response?.data?.files || [];
      fail(
        err.response?.data?.error || 'Не удалось отправить файлы. Проверьте соединение.',
        reports.map((r) => ({ name: r.name, size: r.size, doc_mode: r.doc_mode, status: r.error ? 'error' : 'done', error: r.error })),
      );
    }
  };

  // Poll the background job until it needs a decision or finishes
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
        if (data.job.status === 'preview') {
          setTimeout(() => !cancelled && setStep('preview'), 500);
          return;
        }
        if (data.job.status === 'done') {
          sessionStorage.removeItem(jobKey(id));
          setTimeout(() => !cancelled && setStep('done'), 700);
          return;
        }
        if (data.job.status === 'error') {
          fail(data.job.error || 'Ошибка обработки файлов', data.job.files.map((f) => ({ ...f })));
          return;
        }
      } catch (err: any) {
        if (cancelled) return;
        if (err.response?.status === 404) {
          fail(err.response.data?.error || 'Задача не найдена');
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

  const handleConfirm = async () => {
    if (!jobId) return;
    setBusy(true);
    try {
      const { data } = await api.post<{ job: UploadJob }>(`/tests/upload-jobs/${jobId}/confirm`);
      setJob(data.job);
      setStep('processing');
    } catch (err: any) {
      fail(err.response?.data?.error || 'Не удалось добавить вопросы');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (jobId) api.delete(`/tests/upload-jobs/${jobId}`).catch(() => {});
    forgetJob();
    setStep('upload');
  };

  const displayFiles: DisplayFile[] = job
    ? [
        ...job.files,
        ...skipped.map((s) => ({ name: s.name, size: 0, doc_mode: 'with_answers' as DocMode, status: 'error' as const, error: s.error })),
      ]
    : picked.map((p) => ({ name: p.file.name, size: p.file.size, doc_mode: p.doc_mode, status: phase === 'uploading' ? 'uploading' : 'reading' }));

  // ===== RENDER =====

  if (loadError) {
    return (
      <div className="screen-in w-full max-w-xl mx-auto px-4 py-10">
        <div className="alert-error">{loadError}</div>
        <Link to="/" className="btn-secondary mt-4">К каталогу</Link>
      </div>
    );
  }
  if (!test) return <LoadingSpinner />;

  const canEdit = canEditTest(test, user);
  if (!canEdit) {
    return (
      <div className="screen-in w-full max-w-md mx-auto px-4 py-10 text-center">
        <div className="card p-8">
          <div className="w-14 h-14 bg-atlas-accent-soft rounded-full flex items-center justify-center mx-auto mb-4">
            <Lock size={26} className="text-atlas-accent" />
          </div>
          <h1 className="text-2xl text-atlas-ink mb-2">Нет доступа</h1>
          <p className="text-sm text-atlas-ink-2 mb-5">Дополнять тест могут только его автор и администратор.</p>
          <Link to={`/tests/${id}`} className="btn-primary justify-center w-full">Вернуться к тесту</Link>
        </div>
      </div>
    );
  }

  if (step === 'processing') {
    return (
      <UploadProcessing
        append
        title={test.title}
        phase={phase}
        uploadPct={uploadPct}
        job={job}
        files={displayFiles}
        connectionLost={connectionLost}
      />
    );
  }

  if (step === 'preview' && job?.preview) {
    return (
      <AppendPreviewScreen
        job={job}
        testTitle={test.title}
        currentCount={test.question_count ?? 0}
        busy={busy}
        onConfirm={handleConfirm}
        onCancel={handleCancel}
      />
    );
  }

  if (step === 'done' && job?.result) {
    return (
      <UploadDone
        append
        job={{ ...job, title: test.title }}
        onOpen={() => navigate(`/tests/${id}`)}
        onReview={() => navigate(`/tests/${id}/edit`)}
      />
    );
  }

  if (step === 'failed' && failure) {
    return (
      <UploadFailed
        heading="Не удалось дополнить тест"
        error={failure.error}
        files={failure.files}
        onBack={() => { forgetJob(); setStep('upload'); }}
      />
    );
  }

  if (step === 'confirm') {
    const withNotes = confirmFiles.filter((f) => f.warnings.length > 0 || f.error);
    return (
      <div className="screen-in w-full max-w-xl mx-auto px-4 py-8">
        <div className="card p-6">
          <div className="flex items-start gap-3 mb-4">
            <AlertTriangle size={24} className="text-atlas-accent shrink-0 mt-0.5 up-pop" />
            <div>
              <h2 className="font-semibold text-lg">Проверьте перед обработкой</h2>
              <p className="text-atlas-ink-2 text-sm mt-1">В некоторых файлах есть то, о чём стоит знать.</p>
            </div>
          </div>
          <ul className="space-y-2 mb-5">
            {withNotes.map((f, i) => (
              <li key={f.name + i} className="rounded-lg border border-atlas-border p-3 up-row-in" style={{ animationDelay: `${i * 60}ms` }}>
                <p className="text-sm font-medium text-atlas-ink truncate">{f.name}</p>
                {f.error && <p className="text-xs text-atlas-danger mt-1">• {f.error} — файл будет пропущен</p>}
                {f.warnings.map((w, wi) => <p key={wi} className="text-xs text-atlas-accent mt-1">• {w}</p>)}
              </li>
            ))}
          </ul>
          <div className="flex gap-3">
            <button onClick={() => setStep('upload')} className="btn-secondary flex-1 justify-center"><X size={16} /> Отменить</button>
            <button onClick={() => handleUpload(true)} className="btn-primary flex-1 justify-center">Всё равно продолжить</button>
          </div>
        </div>
      </div>
    );
  }

  // Upload step
  return (
    <div className="screen-in w-full max-w-xl mx-auto px-4 py-8">
      <Link to={`/tests/${id}`} className="inline-flex items-center gap-1.5 text-sm text-atlas-ink-2 hover:text-atlas-ink mb-4">
        <ArrowLeft size={15} /> К тесту
      </Link>
      <p className="eyebrow mb-1">Дополнить тест</p>
      <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink mb-2 break-words">{test.title}</h1>
      <p className="text-atlas-ink-2 mb-6 text-[15px]">
        Сейчас в тесте <b className="metric font-medium text-atlas-ink">{test.question_count ?? 0}</b> {qWord(test.question_count ?? 0)}.
        Загрузите файлы — ИИ найдёт в них вопросы, а те, что уже есть в тесте, пропустит. Перед добавлением вы увидите, сколько вопросов новых.
      </p>

      {error && <div className="alert-error mb-4 up-fade-in">{error}</div>}

      <UploadFilePicker picked={picked} onChange={setPicked} docMode={docMode} onDocModeChange={setDocMode} onError={setError} />

      <div className="flex gap-3 mt-4">
        <Link to={`/tests/${id}`} className="btn-secondary">Отмена</Link>
        <button onClick={() => handleUpload()} disabled={picked.length === 0 || totalSize > MAX_TOTAL_SIZE} className="btn-primary flex-1 justify-center">
          <Upload size={16} />
          {picked.length > 1 ? `Найти вопросы в ${picked.length} файлах` : 'Найти вопросы'}
        </button>
      </div>
      <p className="text-xs text-atlas-ink-3 mt-3">До {MAX_FILES} файлов, каждый до 50 MB. Сам тест не изменится, пока вы не подтвердите добавление.</p>
    </div>
  );
}

/* ── Preview: what will be added ─────────────────────────── */

function AppendPreviewScreen({
  job, testTitle, currentCount, busy, onConfirm, onCancel,
}: {
  job: UploadJob;
  testTitle: string;
  currentCount: number;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const p = job.preview!;
  const [open, setOpen] = useState(p.new > 0 && p.new <= 5);
  const failedFiles = job.files.filter((f) => f.status === 'error');

  return (
    <div className="up-motion w-full max-w-2xl mx-auto px-4 py-8">
      <div className="text-center mb-6 screen-in">
        <p className="eyebrow mb-1">Проверьте перед добавлением</p>
        <h1 className="text-[26px] sm:text-[32px] leading-tight text-atlas-ink break-words">«{testTitle}»</h1>
      </div>

      <div className="card p-5 mb-4 up-row-in">
        <div className="flex items-center gap-4">
          <span className={`w-12 h-12 rounded-full flex items-center justify-center shrink-0 ${p.new > 0 ? 'bg-atlas-success-soft text-atlas-success' : 'bg-atlas-surface-2 text-atlas-ink-2'}`}>
            <PlusCircle size={24} />
          </span>
          <div className="min-w-0">
            <p className="text-[26px] sm:text-[30px] leading-none text-atlas-ink">
              {p.new > 0 ? <>+<span className="metric">{p.new}</span> {plural(p.new, 'новый вопрос', 'новых вопроса', 'новых вопросов')}</> : 'Новых вопросов нет'}
            </p>
            <p className="text-sm text-atlas-ink-2 mt-1.5">
              {p.new > 0
                ? <>В тесте станет <b className="metric font-medium text-atlas-ink">{currentCount + p.new}</b> {qWord(currentCount + p.new)} (сейчас {currentCount}). Вопросы без уверенного ответа попадут на проверку.</>
                : 'Все вопросы из файлов уже есть в тесте — добавлять нечего.'}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-4 up-row-in" style={{ animationDelay: '.08s' }}>
        <PreviewStat label="найдено в файлах" value={p.found} />
        <PreviewStat label="уже есть в тесте — пропущу" value={p.existing} tone="accent" icon />
        <PreviewStat label="повторов между файлами" value={p.file_duplicates} />
      </div>

      {failedFiles.length > 0 && (
        <div className="alert-warning text-sm mb-4 up-row-in">
          {failedFiles.map((f) => <p key={f.name}>«{f.name}»: {f.error} — файл пропущен</p>)}
        </div>
      )}

      {p.new > 0 && (
        <div className="card mb-5 up-row-in overflow-hidden" style={{ animationDelay: '.14s' }}>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-atlas-surface-2 transition-colors"
            aria-expanded={open}
          >
            <span className="text-sm font-medium text-atlas-ink">Какие вопросы добавятся</span>
            <ChevronDown size={18} className={`text-atlas-ink-2 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
          </button>
          {open && (
            <ol className="divide-y divide-atlas-border border-t border-atlas-border max-h-[420px] overflow-y-auto">
              {p.questions.map((q, i) => (
                <li key={i} className="flex gap-3 px-4 py-3 text-sm">
                  <span className="num-badge">{i + 1}</span>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="text-atlas-ink whitespace-pre-line break-words"><MathText text={q.text} /></p>
                    <p className="text-xs text-atlas-ink-2 mt-1 line-clamp-2 break-words"><MathText text={q.type === 'text' ? ['Письменный', ...q.options.slice(0, 1)].join(': ') : q.options.join(' · ')} pictures="label" /></p>
                  </div>
                </li>
              ))}
              {p.new > p.questions.length && (
                <li className="px-4 py-3 text-[13px] text-atlas-ink-2">… и ещё {p.new - p.questions.length}</li>
              )}
            </ol>
          )}
        </div>
      )}

      <div className="flex flex-col-reverse sm:flex-row gap-3 up-row-in" style={{ animationDelay: '.2s' }}>
        <button onClick={onCancel} disabled={busy} className="btn-secondary btn-lg sm:flex-1 justify-center">
          <X size={16} /> {p.new > 0 ? 'Отменить' : 'Загрузить другие файлы'}
        </button>
        {p.new > 0 && (
          <button onClick={onConfirm} disabled={busy} className="btn-primary btn-lg sm:flex-1 justify-center">
            <FilePlus2 size={16} /> Добавить {p.new} {qWord(p.new)}
          </button>
        )}
      </div>
    </div>
  );
}

function PreviewStat({ label, value, tone = 'ink', icon = false }: { label: string; value: number; tone?: 'ink' | 'accent'; icon?: boolean }) {
  return (
    <div className="rounded-lg bg-atlas-surface-2 border border-atlas-border px-3 py-2.5 flex sm:block items-center justify-between gap-3">
      <div className={`metric text-xl leading-none flex items-center gap-1.5 ${tone === 'accent' ? 'text-atlas-accent' : 'text-atlas-ink'}`}>
        {icon && <CopyX size={16} />}{value}
      </div>
      <div className="text-[12px] text-atlas-ink-2 sm:mt-1.5 leading-tight text-right sm:text-left">{label}</div>
    </div>
  );
}
