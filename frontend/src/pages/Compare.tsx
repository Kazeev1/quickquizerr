import { useState, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Upload, X, FileText, GitCompare, Loader2, CheckCircle, AlertCircle, Plus, Library, BookOpen } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../contexts/AuthContext';
import TestPicker from '../components/TestPicker';
import type { Test } from '../types';

const MAX_FILES = 10;
const MAX_TESTS = 5;

interface FileResult {
  name: string;
  count: number;
  kind?: 'file' | 'test';
  id?: number;
}

interface UniqueQuestion {
  text: string;
  options: string[];
  correct_answers: number[];
  confidence: number;
  source: string;
  source_kind?: 'file' | 'test';
}

interface CompareResult {
  files: FileResult[];
  unique_questions: UniqueQuestion[];
  unique_count: number;
  total_count: number;
  duplicate_count: number;
  /** Unique file questions the selected tests don't have; null when no test was selected. */
  new_count?: number | null;
}

export default function Compare() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [searchParams] = useSearchParams();
  const [files, setFiles] = useState<File[]>([]);
  const [tests, setTests] = useState<Test[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [onlyNew, setOnlyNew] = useState(true);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [error, setError] = useState('');

  // Create test form
  const [showForm, setShowForm] = useState(false);
  const [testTitle, setTestTitle] = useState('');
  const [testUniversity, setTestUniversity] = useState('');
  const [testAccess, setTestAccess] = useState('public');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<number | null>(null);

  // ?test=<id> preselects a test (link from the test page)
  useEffect(() => {
    const id = Number(searchParams.get('test'));
    if (!user || !id) return;
    api
      .get(`/tests/${id}`)
      .then(({ data }) => setTests((prev) => (prev.some((t) => t.id === id) ? prev : [data.test, ...prev])))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  if (!user) {
    return (
      <div className="screen-in max-w-xl mx-auto px-4 py-16 text-center">
        <AlertCircle size={48} className="mx-auto text-atlas-accent mb-4" />
        <p className="text-atlas-ink-2 mb-4">Войдите в аккаунт для использования сравнения файлов</p>
        <button onClick={() => navigate('/login')} className="btn-primary">Войти</button>
      </div>
    );
  }

  const addFiles = (newFiles: FileList | null) => {
    if (!newFiles) return;
    const valid = Array.from(newFiles).filter((f) => {
      const ext = f.name.toLowerCase().split('.').pop();
      return ['pdf', 'doc', 'docx', 'txt'].includes(ext || '');
    });
    setFiles((prev) => {
      const existing = new Set(prev.map((f) => f.name));
      const toAdd = valid.filter((f) => !existing.has(f.name));
      return [...prev, ...toAdd].slice(0, MAX_FILES);
    });
    setResult(null);
    setError('');
  };

  const removeFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
    setResult(null);
  };

  const changeTests = (next: Test[]) => {
    setTests(next);
    setResult(null);
    setError('');
  };

  const sourceCount = files.length + tests.length;
  const hasTests = !!result && result.new_count != null;
  const shownQuestions = result
    ? hasTests && onlyNew
      ? result.unique_questions.filter((q) => q.source_kind === 'file')
      : result.unique_questions
    : [];

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  };

  const handleCompare = async () => {
    if (sourceCount < 2) {
      setError('Добавьте минимум 2 источника: файлы или тесты');
      return;
    }
    setLoading(true);
    setError('');
    setResult(null);
    setShowForm(false);
    setCreated(null);

    try {
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f));
      if (tests.length) fd.append('test_ids', JSON.stringify(tests.map((t) => t.id)));
      const { data } = await api.post('/compare', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setResult(data);
      setOnlyNew(true);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Ошибка сравнения файлов');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateTest = async () => {
    if (!testTitle.trim() || !result || shownQuestions.length === 0) return;
    setCreating(true);
    try {
      const { data } = await api.post('/compare/create-test', {
        title: testTitle.trim(),
        university: testUniversity.trim(),
        access_type: testAccess,
        question_type: 'single',
        questions: shownQuestions,
      });
      setCreated(data.id);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Ошибка создания теста');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="screen-in max-w-3xl mx-auto px-4 py-8">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <GitCompare size={28} className="text-atlas-accent" />
          <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink">Сравнить файлы или тесты</h1>
        </div>
        <p className="text-atlas-ink-3 text-sm">
          Добавьте файлы (PDF, DOC, DOCX, TXT) и/или тесты из каталога — ИИ извлечёт вопросы из файлов, найдёт
          уникальные и предложит создать тест без повторений. С тестом из каталога сразу видно, каких вопросов в нём ещё нет.
        </p>
      </div>

      {/* Drop zone */}
      <div
        className="border-2 border-dashed border-atlas-accent-line rounded-xl p-6 sm:p-8 text-center cursor-pointer hover:border-atlas-accent hover:bg-atlas-accent-soft transition-colors mb-4"
        onDrop={handleDrop}
        onDragOver={(e) => e.preventDefault()}
        onClick={() => fileInputRef.current?.click()}
      >
        <Upload size={32} className="mx-auto text-atlas-accent mb-3" />
        <p className="font-medium text-atlas-ink-2">Перетащите файлы или нажмите для выбора</p>
        <p className="text-sm text-atlas-ink-3 mt-1">PDF, DOC, DOCX, TXT · до 10 файлов · 50 MB каждый</p>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.doc,.docx,.txt"
          className="hidden"
          onChange={(e) => addFiles(e.target.files)}
        />
      </div>

      <button type="button" onClick={() => setPickerOpen(true)} className="btn-secondary w-full mb-4">
        <Library size={16} /> {tests.length ? 'Изменить выбор тестов' : 'Добавить тест из каталога'}
        <span className="text-atlas-ink-2 font-normal">· до {MAX_TESTS}</span>
      </button>

      <TestPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        selected={tests}
        max={MAX_TESTS}
        onChange={changeTests}
      />

      {/* Source list */}
      {sourceCount > 0 && (
        <div className="space-y-2 mb-4">
          {tests.map((t) => (
            <div key={`t${t.id}`} className="flex items-center gap-3 bg-atlas-accent-soft border border-atlas-accent-line rounded-lg px-4 py-2.5">
              <BookOpen size={16} className="text-atlas-accent shrink-0" />
              <span className="text-sm text-atlas-ink flex-1 truncate">{t.title}</span>
              <span className="chip-accent shrink-0">Тест</span>
              <span className="text-xs text-atlas-ink-2 shrink-0 tabular-nums">{t.question_count} вопр.</span>
              <button
                onClick={() => changeTests(tests.filter((x) => x.id !== t.id))}
                className="text-atlas-ink-3 hover:text-atlas-danger shrink-0"
                aria-label="Убрать тест"
              >
                <X size={16} />
              </button>
            </div>
          ))}
          {files.map((f, i) => (
            <div key={i} className="flex items-center gap-3 bg-atlas-surface border border-atlas-border rounded-lg px-4 py-2.5">
              <FileText size={16} className="text-atlas-accent shrink-0" />
              <span className="text-sm text-atlas-ink-2 flex-1 truncate">{f.name}</span>
              <span className="text-xs text-atlas-ink-3 shrink-0">{(f.size / 1024).toFixed(0)} KB</span>
              <button onClick={() => removeFile(i)} className="text-atlas-ink-3 hover:text-atlas-danger shrink-0">
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      {sourceCount > 0 && (
        <button
          onClick={handleCompare}
          disabled={loading || sourceCount < 2}
          className="btn-primary w-full mb-6"
        >
          {loading ? (
            <><Loader2 size={16} className="animate-spin" /> {files.length ? 'Анализирую файлы...' : 'Сравниваю...'}</>
          ) : sourceCount < 2 ? (
            <><GitCompare size={16} /> Добавьте ещё файл или тест</>
          ) : (
            <><GitCompare size={16} /> Сравнить ({sourceCount})</>
          )}
        </button>
      )}

      {error && (
        <div className="flex items-center gap-2 text-atlas-danger bg-atlas-danger-soft border border-atlas-danger-soft rounded-lg px-4 py-3 mb-4 text-sm">
          <AlertCircle size={16} /> {error}
        </div>
      )}

      {/* Results */}
      {result && (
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

          {/* Per-file breakdown */}
          <div className="card p-4">
            <h3 className="font-semibold text-sm text-atlas-ink-2 mb-3">Источники</h3>
            <div className="space-y-2">
              {result.files.map((f, i) => (
                <div key={i} className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2 min-w-0">
                    {f.kind === 'test' ? (
                      <BookOpen size={14} className="text-atlas-accent shrink-0" />
                    ) : (
                      <FileText size={14} className="text-atlas-accent shrink-0" />
                    )}
                    <span className="truncate text-atlas-ink-2">{f.name}</span>
                    {f.kind === 'test' && <span className="chip-accent shrink-0">Тест</span>}
                  </div>
                  <span className="text-atlas-ink-3 shrink-0 ml-2">{f.count} вопросов</span>
                </div>
              ))}
            </div>
          </div>

          {/* Unique questions list */}
          <div className="card p-4">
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
            {shownQuestions.length === 0 && (
              <p className="text-sm text-atlas-ink-2 py-2">
                Все вопросы из файлов уже есть в выбранных тестах.
              </p>
            )}
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {shownQuestions.map((q, i) => (
                <div key={i} className="text-sm border-b border-atlas-border pb-2 last:border-0 last:pb-0">
                  <div className="flex items-start gap-2">
                    <span className="text-xs font-bold text-atlas-accent shrink-0 mt-0.5">{i + 1}</span>
                    <div className="min-w-0">
                      <p className="text-atlas-ink">{q.text}</p>
                      <p className="text-xs text-atlas-ink-2 mt-0.5">
                        {q.source_kind === 'test' ? 'из теста' : 'из'}: {q.source}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Create test */}
          {!created ? (
            shownQuestions.length === 0 ? null : !showForm ? (
              <button onClick={() => setShowForm(true)} className="btn-primary w-full">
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
                  <input
                    className="input"
                    placeholder="Университет (необязательно)"
                    value={testUniversity}
                    onChange={(e) => setTestUniversity(e.target.value)}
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
              <p className="font-semibold text-atlas-success mb-3">Тест успешно создан!</p>
              <div className="flex gap-2 justify-center">
                <button onClick={() => navigate(`/tests/${created}/edit`)} className="btn-secondary btn-sm">
                  Редактировать
                </button>
                <button onClick={() => navigate(`/tests/${created}`)} className="btn-primary btn-sm">
                  Открыть тест
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
