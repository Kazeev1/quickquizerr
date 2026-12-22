import { useState, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Upload, Plus, Trash2, AlertTriangle, CheckCircle,
  Loader2, ChevronDown, ChevronUp, X, Lock
} from 'lucide-react';
import api from '../api/client';
import UniversityField from '../components/UniversityField';
import type { DocMode, UploadFileReport, UploadJob } from '../types';
import UploadFilePicker, { type PickedFile, MAX_FILES, MAX_TOTAL_SIZE, mb } from '../components/UploadFilePicker';
import { UploadProcessing, UploadDone, UploadFailed, type ClientPhase, type DisplayFile } from '../components/UploadProgress';
import { useAuth } from '../contexts/AuthContext';

interface QuestionForm {
  text: string;
  options: string[];
  correct_answers: number[];
}

const emptyQuestion = (): QuestionForm => ({
  text: '',
  options: ['', '', '', ''],
  correct_answers: [0],
});

type Step = 'meta' | 'method' | 'upload' | 'manual' | 'processing' | 'confirm' | 'done' | 'failed';

const JOB_STORAGE_KEY = 'atlas_upload_job';
const POLL_MS = 1500;

const savedJob = (): { id: string; title: string } | null => {
  try { return JSON.parse(sessionStorage.getItem(JOB_STORAGE_KEY) || 'null'); } catch { return null; }
};

export default function CreateTest() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const resumeJob = useRef(savedJob());
  const [step, setStep] = useState<Step>(resumeJob.current ? 'processing' : 'meta');

  const [meta, setMeta] = useState({ title: resumeJob.current?.title || '', university: '', access_type: 'public', question_type: 'single' });
  const [docMode, setDocMode] = useState<DocMode>('with_answers');
  const [picked, setPicked] = useState<PickedFile[]>([]);
  const [questions, setQuestions] = useState<QuestionForm[]>([emptyQuestion()]);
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

  const setMetaField = (k: keyof typeof meta) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setMeta((m) => ({ ...m, [k]: e.target.value }));

  // --- Meta step ---
  const handleMetaNext = (e: React.FormEvent) => {
    e.preventDefault();
    if (!meta.title.trim()) { setError('Введите название теста'); return; }
    setError('');
    setStep('method');
  };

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
  const addQuestion = () => setQuestions((q) => [...q, emptyQuestion()]);
  const removeQuestion = (i: number) => setQuestions((q) => q.filter((_, idx) => idx !== i));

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
        if (meta.question_type === 'single') return { ...q, correct_answers: [oi] };
        const ca = q.correct_answers.includes(oi)
          ? q.correct_answers.filter((x) => x !== oi)
          : [...q.correct_answers, oi];
        return { ...q, correct_answers: ca.length ? ca : [oi] };
      })
    );

  const handleSaveManual = async () => {
    const valid = questions.filter((q) => q.text.trim() && q.options.filter((o) => o.trim()).length >= 2);
    if (valid.length === 0) { setError('Добавьте хотя бы один вопрос с двумя вариантами ответа'); return; }
    setSaving(true);
    setError('');
    try {
      const { data } = await api.post('/tests', { ...meta, questions: valid });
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
              <Link to="/register" className="btn-primary flex-1 justify-center">Зарегистрироваться</Link>
              <Link to="/login" className="btn-secondary flex-1 justify-center">Войти</Link>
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


  if (step === 'meta') {
    return (
      <div className="screen-in w-full max-w-xl mx-auto px-4 py-8">
        <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink mb-6">Создание теста</h1>
        <div className="card p-6">
          <form onSubmit={handleMetaNext} className="space-y-4">
            {error && <div className="bg-atlas-danger-soft border border-atlas-danger-soft text-atlas-danger text-sm rounded-lg px-4 py-3">{error}</div>}
            <div>
              <label className="block text-sm font-medium text-atlas-ink-2 mb-1">Название теста *</label>
              <input className="input" value={meta.title} onChange={setMetaField('title')} required autoFocus placeholder="Например: Анатомия, раздел 3" />
            </div>
            <div>
              <label htmlFor="university" className="block text-sm font-medium text-atlas-ink-2 mb-1">Университет</label>
              <UniversityField id="university" value={meta.university} onChange={(university) => setMeta((m) => ({ ...m, university }))} placeholder="Необязательно" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-atlas-ink-2 mb-1">Доступ</label>
                <select className="input" value={meta.access_type} onChange={setMetaField('access_type')}>
                  <option value="public">Публичный</option>
                  <option value="private">Приватный (по ссылке)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-atlas-ink-2 mb-1">Тип вопросов</label>
                <select className="input" value={meta.question_type} onChange={setMetaField('question_type')}>
                  <option value="single">Один ответ</option>
                  <option value="multiple">Несколько ответов</option>
                </select>
              </div>
            </div>
            <button type="submit" className="btn-primary w-full justify-center">Далее</button>
          </form>
        </div>
      </div>
    );
  }

  if (step === 'method') {
    return (
      <div className="screen-in w-full max-w-xl mx-auto px-4 py-8">
        <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink mb-2">Способ создания</h1>
        <p className="text-atlas-ink-3 mb-6">Тест: <span className="font-medium text-atlas-ink">{meta.title}</span></p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            onClick={() => setStep('upload')}
            className="card p-6 text-left hover:shadow-md hover:border-atlas-accent-line transition-all group"
          >
            <Upload size={32} className="text-atlas-accent mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-lg mb-1">Из файла</h3>
            <p className="text-sm text-atlas-ink-3">Загрузите PDF, DOC, DOCX или TXT — ИИ извлечёт вопросы автоматически</p>
          </button>
          <button
            onClick={() => setStep('manual')}
            className="card p-6 text-left hover:shadow-md hover:border-atlas-accent-line transition-all group"
          >
            <Plus size={32} className="text-atlas-accent mb-3 group-hover:scale-110 transition-transform" />
            <h3 className="font-semibold text-lg mb-1">Вручную</h3>
            <p className="text-sm text-atlas-ink-3">Добавьте вопросы и ответы самостоятельно</p>
          </button>
        </div>
        <button onClick={() => setStep('meta')} className="btn-secondary mt-4">Назад</button>
      </div>
    );
  }

  if (step === 'upload') {
    return (
      <div className="screen-in w-full max-w-xl mx-auto px-4 py-8">
        <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink mb-2">Загрузка файлов</h1>
        <p className="text-atlas-ink-3 mb-6">
          PDF, DOC, DOCX, TXT · до {MAX_FILES} файлов, каждый до 50 MB. Одинаковые вопросы из разных файлов попадут в тест один раз.
        </p>

        {error && <div className="alert-error mb-4 up-fade-in">{error}</div>}

        <UploadFilePicker picked={picked} onChange={setPicked} docMode={docMode} onDocModeChange={setDocMode} onError={setError} />

        <div className="flex gap-3 mt-4">
          <button onClick={() => setStep('method')} className="btn-secondary">Назад</button>
          <button onClick={() => handleUpload()} disabled={picked.length === 0 || totalSize > MAX_TOTAL_SIZE} className="btn-primary flex-1 justify-center">
            <Upload size={16} />
            {picked.length > 1 ? `Обработать ${picked.length} ${picked.length >= 5 ? 'файлов' : 'файла'} с ИИ` : 'Обработать с ИИ'}
          </button>
        </div>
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
    <div className="screen-in max-w-3xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink">Ручное создание</h1>
          <p className="text-atlas-ink-3 text-sm mt-1">{meta.title}</p>
        </div>
        <button onClick={() => setStep('method')} className="btn-secondary btn-sm">Назад</button>
      </div>

      {error && <div className="bg-atlas-danger-soft border border-atlas-danger-soft text-atlas-danger text-sm rounded-lg px-4 py-3 mb-4">{error}</div>}

      <div className="space-y-4">
        {questions.map((q, qi) => (
          <QuestionEditor
            key={qi}
            index={qi}
            question={q}
            questionType={meta.question_type}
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

function QuestionEditor({ index, question, questionType, onTextChange, onOptionChange, onToggleCorrect, onAddOption, onRemoveOption, onRemove }: {
  index: number;
  question: QuestionForm;
  questionType: string;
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
        <div className="space-y-2 pl-8">
          <p className="text-xs text-atlas-ink-3 font-medium">
            {questionType === 'multiple' ? 'Отметьте все правильные ответы:' : 'Отметьте правильный ответ:'}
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
                } ${questionType === 'single' ? 'rounded-full' : ''}`}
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
        </div>
      )}
    </div>
  );
}
