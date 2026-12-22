import { useRef, useState, type DragEvent } from 'react';
import { FileText, Plus, X, Files } from 'lucide-react';
import type { DocMode } from '../types';

/** File list with per-file document mode: used when creating a test and when adding files to one. */

export interface PickedFile { file: File; doc_mode: DocMode }

export const MAX_FILES = 10;
export const MAX_FILE_SIZE = 50 * 1024 * 1024;
export const MAX_TOTAL_SIZE = 100 * 1024 * 1024;

export const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(bytes < 1024 * 1024 ? 2 : 1);
export const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${mb(bytes)} MB`);

/** Splits new files into the ones to add and messages about the ones that don't fit. */
export function checkFiles(current: File[], incoming: Iterable<File>) {
  const added: File[] = [];
  const problems: string[] = [];
  for (const f of incoming) {
    const ext = f.name.toLowerCase().split('.').pop() || '';
    if (!['pdf', 'doc', 'docx', 'txt'].includes(ext)) { problems.push(`«${f.name}»: нужен PDF, DOC, DOCX или TXT`); continue; }
    if (f.size > MAX_FILE_SIZE) { problems.push(`«${f.name}» больше 50 MB`); continue; }
    if ([...current, ...added].some((p) => p.name === f.name && p.size === f.size)) continue;
    if (current.length + added.length >= MAX_FILES) { problems.push(`Можно загрузить не больше ${MAX_FILES} файлов`); break; }
    added.push(f);
  }
  return { added, problems };
}

const modeButton = (mode: DocMode, active: boolean, onClick: () => void, label: string, small = false) => (
      <button
        type="button"
        onClick={onClick}
        className={`flex-1 rounded-md font-medium transition-all duration-200 text-center ${small ? 'py-1 px-2 text-[11.5px]' : 'py-2.5 px-3 text-sm'} ${
          active ? 'bg-atlas-accent text-atlas-accent-ink shadow-sm' : 'text-atlas-ink-3 hover:text-atlas-ink-2'
        }`}
        aria-pressed={active}
        data-mode={mode}
      >
        {label}
      </button>
    );


export default function UploadFilePicker({
  picked, onChange, docMode, onDocModeChange, onError,
}: {
  picked: PickedFile[];
  onChange: (next: PickedFile[]) => void;
  docMode: DocMode;
  onDocModeChange: (mode: DocMode) => void;
  onError: (message: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const totalSize = picked.reduce((s, p) => s + p.file.size, 0);
  const setMode = (i: number, mode: DocMode) => onChange(picked.map((x, xi) => (xi === i ? { ...x, doc_mode: mode } : x)));

  const addFiles = (list: FileList | File[]) => {
    const { added, problems } = checkFiles(picked.map((p) => p.file), Array.from(list));
    onChange([...picked, ...added.map((file) => ({ file, doc_mode: docMode }))]);
    onError(problems.join('. '));
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) addFiles(e.target.files);
    e.target.value = '';
  };

  const setAllModes = (mode: DocMode) => {
    onDocModeChange(mode);
    onChange(picked.map((p) => ({ ...p, doc_mode: mode })));
  };

  return (
    <>
      <div
        className={`border-2 border-dashed rounded-xl text-center cursor-pointer transition-all duration-200 ${picked.length ? 'p-6' : 'p-10'} ${dragging ? 'border-atlas-accent bg-atlas-accent-soft scale-[1.01]' : 'border-atlas-border-strong hover:border-atlas-accent-line'}`}
        onDrop={handleDrop}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onClick={() => fileRef.current?.click()}
      >
        <input ref={fileRef} type="file" accept=".pdf,.doc,.docx,.txt" multiple className="hidden" onChange={handleFileChange} />
        {picked.length ? (
          <p className="font-medium text-atlas-ink-2 flex items-center justify-center gap-2"><Plus size={16} /> Добавить ещё файлы</p>
        ) : (
          <>
            <Files size={48} className={`mx-auto mb-3 transition-colors ${dragging ? 'text-atlas-accent' : 'text-atlas-muted'}`} />
            <p className="font-medium text-atlas-ink-2">Перетащите файлы или нажмите для выбора</p>
            <p className="text-sm text-atlas-ink-2 mt-1">PDF, DOC, DOCX или TXT, до {MAX_FILES} файлов по 50 MB</p>
          </>
        )}
      </div>

      {picked.length > 0 && (
        <ul className="mt-4 space-y-2">
          {picked.map((p, i) => (
            <li key={p.file.name + p.file.size} className="card px-3 py-2.5 up-row-in" style={{ animationDelay: `${i * 40}ms` }}>
              <div className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-lg bg-atlas-accent-soft text-atlas-accent flex items-center justify-center shrink-0">
                  <FileText size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-atlas-ink truncate">{p.file.name}</p>
                  <p className="text-xs text-atlas-ink-3 metric">{fileSize(p.file.size)}</p>
                </div>
                {picked.length > 1 && (
                  <div className="hidden sm:flex rounded-lg bg-atlas-surface-2 border border-atlas-border p-0.5 gap-0.5 w-[230px] whitespace-nowrap">
                    {modeButton('with_answers', p.doc_mode === 'with_answers', () => setMode(i, 'with_answers'), 'С ответами', true)}
                    {modeButton('without_answers', p.doc_mode === 'without_answers', () => setMode(i, 'without_answers'), 'Только вопросы', true)}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onChange(picked.filter((_, xi) => xi !== i))}
                  className="p-1.5 text-atlas-ink-3 hover:text-atlas-danger transition-colors"
                  aria-label={`Убрать ${p.file.name}`}
                >
                  <X size={16} />
                </button>
              </div>
              {picked.length > 1 && (
                <div className="sm:hidden flex rounded-lg bg-atlas-surface-2 border border-atlas-border p-0.5 gap-0.5 mt-2">
                  {modeButton('with_answers', p.doc_mode === 'with_answers', () => setMode(i, 'with_answers'), 'С ответами', true)}
                  {modeButton('without_answers', p.doc_mode === 'without_answers', () => setMode(i, 'without_answers'), 'Только вопросы', true)}
                </div>
              )}
            </li>
          ))}
          <li className={`text-xs text-right metric ${totalSize > MAX_TOTAL_SIZE ? 'text-atlas-danger' : 'text-atlas-ink-3'}`}>
            {picked.length} из {MAX_FILES} · {mb(totalSize)} из 100 MB
          </li>
        </ul>
      )}
      {picked.length > 0 && (
        <div className="mt-5">
        {/* Default doc mode for all files */}
        <p className="eyebrow mb-2">{picked.length > 1 ? 'Режим для всех файлов' : 'Режим'}</p>
        <div className="card p-1 flex mb-2 gap-1">
          {modeButton('with_answers', picked.length ? picked.every((p) => p.doc_mode === 'with_answers') : docMode === 'with_answers', () => setAllModes('with_answers'), '✓ Документ с ответами')}
          {modeButton('without_answers', picked.length ? picked.every((p) => p.doc_mode === 'without_answers') : docMode === 'without_answers', () => setAllModes('without_answers'), '? Только вопросы')}
        </div>
        <p className="text-xs text-atlas-ink-2">
          {docMode === 'with_answers'
            ? 'GPT-6 Luna извлечёт вопросы и отмеченные ответы; для вопросов без ответа в файле ответы найдёт GPT-6.2 Sol, а спорные отправятся на вашу проверку.'
            : 'GPT-6 Luna извлечёт вопросы и варианты, GPT-6.2 Sol подберёт ответы, а вопросы с низкой уверенностью отправятся на вашу проверку.'}
          {picked.length > 1 && ' Режим можно поменять для каждого файла отдельно.'}
        </p>
        </div>
      )}
    </>
  );
}
