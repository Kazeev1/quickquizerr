import { useState, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Upload, X, FileText, GitCompare, Loader2, AlertCircle, Library, BookOpen } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../contexts/AuthContext';
import { authUrl } from '../lib/returnTo';
import ActionTile from '../components/ActionTile';
import { checkFiles, fileSize, MAX_FILES } from '../components/UploadFilePicker';
import TestPicker from '../components/TestPicker';
import CompareList from '../components/CompareList';
import { compareChanged } from '../lib/compareJobs';
import type { Test } from '../types';

const MAX_TESTS = 5;

export default function Compare() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [searchParams] = useSearchParams();
  const [files, setFiles] = useState<File[]>([]);
  const [tests, setTests] = useState<Test[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  /** Share of the files sent, 0–1; null when nothing is being sent. */
  const [uploaded, setUploaded] = useState<number | null>(null);
  const loading = uploaded !== null;
  const [error, setError] = useState('');

  // The upload goes on when the person opens another page of the site: don't pull them back here
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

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
        <button onClick={() => navigate(authUrl('/compare'))} className="btn-primary">Войти</button>
      </div>
    );
  }

  const addFiles = (newFiles: FileList | null) => {
    if (!newFiles) return;
    const { added, problems } = checkFiles(files, Array.from(newFiles));
    setFiles([...files, ...added]);
    setError(problems.join('. '));
  };

  const removeFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const changeTests = (next: Test[]) => {
    setTests(next);
    setError('');
  };

  const sourceCount = files.length + tests.length;

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!loading) addFiles(e.dataTransfer.files);
  };

  const handleCompare = async () => {
    if (sourceCount < 2) {
      setError('Добавьте минимум 2 источника: файлы или тесты');
      return;
    }
    setUploaded(0);
    setError('');
    // Closing the tab while files are being sent loses them; after that the server works on its own
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f));
      if (tests.length) fd.append('test_ids', JSON.stringify(tests.map((t) => t.id)));
      const { data } = await api.post<{ id: string }>('/compare', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (e) => setUploaded(e.total ? e.loaded / e.total : 0),
      });
      compareChanged();
      if (mounted.current) navigate(`/compare/${data.id}`);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Не удалось отправить файлы. Проверьте соединение.');
      setUploaded(null);
    } finally {
      window.removeEventListener('beforeunload', warn);
    }
  };

  return (
    <div className="screen-in w-full max-w-3xl mx-auto px-4 py-8">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <GitCompare size={28} className="text-atlas-accent" />
          <h1 className="text-[28px] sm:text-[34px] leading-tight text-atlas-ink">Сравнить файлы или тесты</h1>
        </div>
        <p className="text-atlas-ink-2 text-sm">
          Добавьте от двух файлов или тестов в любом сочетании. ИИ найдёт совпадения и уникальные вопросы
          и предложит собрать тест без повторений.
        </p>
      </div>

      {/* The two kinds of sources, side by side: files can be dropped on either */}
      <div
        className="grid gap-3 lg:grid-cols-2 mb-4"
        onDrop={handleDrop}
        onDragOver={(e) => { e.preventDefault(); if (!loading) setDragging(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      >
        <ActionTile
          icon={<Upload size={22} />}
          title={files.length ? 'Добавить ещё файлы' : 'Загрузить файлы'}
          sub={files.length ? `Добавлено ${files.length} из ${MAX_FILES}` : `PDF, DOC, DOCX или TXT, до ${MAX_FILES} файлов по 50 MB`}
          button="Загрузить файлы"
          quiet={sourceCount >= 2}
          dragging={dragging}
          disabled={loading}
          onClick={() => fileInputRef.current?.click()}
        />
        <ActionTile
          icon={<Library size={22} />}
          title={tests.length ? 'Изменить выбор тестов' : 'Выбрать тест из каталога'}
          sub={tests.length ? `Выбрано ${tests.length} из ${MAX_TESTS}` : `Готовые тесты Atlas, до ${MAX_TESTS}`}
          button="Выбрать тест"
          quiet={sourceCount >= 2}
          disabled={loading}
          onClick={() => setPickerOpen(true)}
        />
      </div>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.doc,.docx,.txt"
        className="hidden"
        onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
      />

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
                className="p-3 -my-3 -mr-3 text-atlas-ink-3 hover:text-atlas-danger shrink-0"
                aria-label={`Убрать тест ${t.title}`}
              >
                <X size={16} />
              </button>
            </div>
          ))}
          {files.map((f, i) => (
            <div key={i} className="flex items-center gap-3 bg-atlas-surface border border-atlas-border rounded-lg px-4 py-2.5">
              <FileText size={16} className="text-atlas-accent shrink-0" />
              <span className="text-sm text-atlas-ink-2 flex-1 truncate">{f.name}</span>
              <span className="text-xs text-atlas-ink-3 shrink-0">{fileSize(f.size)}</span>
              <button
                onClick={() => removeFile(i)}
                className="p-3 -my-3 -mr-3 text-atlas-ink-3 hover:text-atlas-danger shrink-0"
                aria-label={`Убрать файл ${f.name}`}
              >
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
            <><Loader2 size={16} className="animate-spin" /> {!files.length ? 'Запускаю…' : uploaded < 1 ? `Отправляю файлы: ${Math.round(uploaded * 100)}%` : 'Читаю файлы…'}</>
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

      <CompareList />
    </div>
  );
}
