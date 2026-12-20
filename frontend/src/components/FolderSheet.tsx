import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { createPortal } from 'react-dom';
import { X, Pencil, Trash2, FolderMinus, FolderOutput, Globe, EyeOff, Eye } from 'lucide-react';
import api from '../api/client';
import type { Test, TestFolder } from '../types';
import TestCard from './TestCard';
import LoadingSpinner from './LoadingSpinner';
import { testsWord } from './FolderCard';
import { useFavoriteToggle } from '../hooks/useFavoriteToggle';
import { useAuth } from '../contexts/AuthContext';

interface Props {
  folderId: number;
  /** Start with the name field open (a folder that was just made). */
  startRenaming?: boolean;
  onClose: () => void;
  /** Something in the folder changed; the catalog should reload. */
  onChanged: () => void;
}

function SheetTest({
  test, readOnly, onRemove, onToggleFavorite, swallowClick,
}: {
  test: Test; readOnly: boolean; onRemove: (t: Test) => void; onToggleFavorite: (t: Test) => void; swallowClick: () => boolean;
}) {
  const drag = useDraggable({ id: `in-${test.id}`, data: { test }, disabled: readOnly });
  return (
    <div
      ref={drag.setNodeRef}
      {...(readOnly ? {} : drag.listeners)}
      className={`dnd-item relative h-full ${readOnly ? '' : 'is-dnd'} ${drag.isDragging ? 'is-source' : ''}`}
      onClickCapture={(e) => { if (swallowClick()) { e.preventDefault(); e.stopPropagation(); } }}
      onDragStart={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <TestCard test={test} onToggleFavorite={onToggleFavorite} />
      {!readOnly && <button
        type="button"
        className="fav-btn absolute bottom-3.5 right-[56px] z-10"
        onClick={() => onRemove(test)}
        aria-label="Вынуть из папки"
        title="Вынуть из папки"
      >
        <FolderMinus size={15} />
      </button>}
    </div>
  );
}

/**
 * An open folder over the catalog: rename it, delete it, open its tests, or take a
 * test out (button on the card, or drag the card out of the panel).
 */
export default function FolderSheet({ folderId, startRenaming = false, onClose, onChanged }: Props) {
  const [folder, setFolder] = useState<TestFolder | null>(null);
  const [tests, setTests] = useState<Test[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState(startRenaming);
  const [name, setName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const { user } = useAuth();
  // Someone else's public folder: look, open tests, hide it from your catalog.
  const readOnly = !folder?.is_own;
  // The owner renames; an admin can rename any folder too.
  const canRename = !!folder?.can_rename;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/folders/${folderId}`);
      setFolder(data.folder);
      setTests(data.tests);
      setName((n) => n || data.folder.name);
      setError('');
    } catch {
      setError('Папка не найдена');
    } finally {
      setLoading(false);
    }
  }, [folderId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (renaming && folder) { nameRef.current?.focus(); nameRef.current?.select(); }
  }, [renaming, folder]);

  // Lock page scroll under the sheet.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !renaming) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, renaming]);

  const saveName = async () => {
    const clean = name.replace(/\s+/g, ' ').trim();
    setRenaming(false);
    if (!folder || !clean || clean === folder.name) { setName(folder?.name ?? ''); return; }
    setFolder({ ...folder, name: clean });
    try {
      await api.patch(`/folders/${folder.id}`, { name: clean });
      onChanged();
    } catch {
      setFolder(folder);
      setName(folder.name);
    }
  };

  const removeTest = async (t: Test) => {
    if (!folder) return;
    const left = tests.filter((x) => x.id !== t.id);
    setTests(left);
    try {
      const { data } = await api.delete(`/folders/${folder.id}/tests/${t.id}`);
      onChanged();
      if (!data.folder) onClose();
      else setFolder((f) => (f ? { ...f, test_count: data.folder.test_count } : f));
    } catch {
      load();
    }
  };

  const setPublic = async (isPublic: boolean) => {
    if (!folder) return;
    setFolder({ ...folder, is_public: isPublic });
    try {
      await api.patch(`/folders/${folder.id}`, { is_public: isPublic });
      onChanged();
    } catch {
      setFolder(folder);
    }
  };

  const setHidden = async (hidden: boolean) => {
    if (!folder) return;
    try {
      if (hidden) await api.post(`/folders/${folder.id}/hide`);
      else await api.delete(`/folders/${folder.id}/hide`);
      onChanged();
      onClose();
    } catch {
      // stays as it was
    }
  };

  const deleteFolder = async () => {
    if (!folder) return;
    try {
      await api.delete(`/folders/${folder.id}`);
      onChanged();
      onClose();
    } catch {
      setConfirmDelete(false);
    }
  };

  const setFavorite = useCallback((id: number, isFavorite: boolean) => {
    setTests((ts) => ts.map((t) => (t.id === id ? { ...t, is_favorite: isFavorite } : t)));
    onChanged();
  }, [onChanged]);
  const toggleFavorite = useFavoriteToggle(setFavorite);

  // Drag a card out of the panel to take it out of the folder.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 320, tolerance: 8 } }),
  );
  const panel = useDroppable({ id: 'panel' });
  const [dragged, setDragged] = useState<Test | null>(null);
  const [outside, setOutside] = useState(false);
  const lastDragEnd = useRef(0);
  const swallowClick = () => Date.now() - lastDragEnd.current < 250;
  const onStart = (e: DragStartEvent) => {
    setDragged((e.active.data.current?.test as Test) ?? null);
    navigator.vibrate?.(12);
  };
  const onEnd = (e: DragEndEvent) => {
    const t = e.active.data.current?.test as Test | undefined;
    const out = !e.over;
    setDragged(null);
    setOutside(false);
    lastDragEnd.current = Date.now();
    if (t && out) removeTest(t);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={onStart}
      onDragOver={(e) => setOutside(!e.over)}
      onDragMove={(e) => setOutside(!e.over)}
      onDragEnd={onEnd}
      onDragCancel={() => { setDragged(null); setOutside(false); lastDragEnd.current = Date.now(); }}
    >
      {createPortal(
        <div className="folder-sheet fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-6" role="dialog" aria-modal="true" aria-label={folder ? `Папка «${folder.name}»` : 'Папка'}>
          <div
            className={`absolute inset-0 bg-black/55 backdrop-blur-[3px] transition-colors ${dragged && outside ? 'bg-black/35' : ''}`}
            onClick={onClose}
          />
          {dragged && (
            <div className={`folder-out-hint ${outside ? 'is-on' : ''}`} aria-hidden>
              <FolderOutput size={15} /> {outside ? 'Отпустите, чтобы вынуть из папки' : 'Перетащите за пределы папки, чтобы вынуть'}
            </div>
          )}
          <div
            ref={panel.setNodeRef}
            className={`folder-panel relative w-full sm:max-w-[980px] max-h-[calc(100dvh-72px)] sm:max-h-[86vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-atlas-bg border border-atlas-border shadow-[0_24px_64px_-16px_rgba(0,0,0,0.6)] ${dragged && outside ? 'is-leaving' : ''}`}
          >
            <div className="flex items-start gap-3 px-5 sm:px-6 pt-5 pb-4 border-b border-atlas-border">
              <div className="flex-1 min-w-0">
                <div className="eyebrow mb-1.5">Папка</div>
                {renaming ? (
                  <input
                    ref={nameRef}
                    className="input text-[20px] font-display py-1.5"
                    value={name}
                    maxLength={60}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={saveName}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); saveName(); }
                      if (e.key === 'Escape') { e.preventDefault(); setName(folder?.name ?? ''); setRenaming(false); }
                    }}
                    aria-label="Название папки"
                    placeholder="Название папки"
                  />
                ) : (
                  <button
                    type="button"
                    className="group flex items-center gap-2 max-w-full text-left"
                    onClick={() => folder && canRename && setRenaming(true)}
                    title={canRename ? 'Переименовать' : undefined}
                    disabled={!canRename}
                  >
                    <h2 className="text-[24px] sm:text-[26px] leading-[1.15] text-atlas-ink truncate m-0">{folder?.name ?? ' '}</h2>
                    {folder && canRename && <Pencil size={14} className="shrink-0 text-atlas-ink-3 group-hover:text-atlas-accent transition-colors" />}
                  </button>
                )}
                {renaming && folder && (
                  <div className="mt-1 text-[12px] text-atlas-ink-3">Enter — сохранить, Esc — отмена</div>
                )}
                {folder && (
                  <div className="mt-1 text-[13px] text-atlas-ink-3">
                    {tests.length} {testsWord(tests.length)}
                    {folder.is_public && (
                      <span className="ml-2 inline-flex items-center gap-1 text-atlas-success">
                        <Globe size={12} /> Публичная{!folder.is_own && folder.owner_name ? ` · ${folder.owner_name}` : ''}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <button onClick={onClose} className="btn-ghost p-2 -mr-2" aria-label="Закрыть папку">
                <X size={18} />
              </button>
            </div>
  
            <div className="flex-1 overflow-y-auto overscroll-contain px-5 sm:px-6 py-5">
              {loading ? (
                <LoadingSpinner label="Открываем папку..." />
              ) : error ? (
                <p className="text-[14px] text-atlas-ink-2 py-10 text-center">{error}</p>
              ) : (
                <div className="grid gap-3.5 grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
                  {tests.map((t) => (
                    <SheetTest key={t.id} test={t} readOnly={readOnly} onRemove={removeTest} onToggleFavorite={toggleFavorite} swallowClick={swallowClick} />
                  ))}
                </div>
              )}
            </div>
  
            {folder && (folder.is_own || user) && (
              <div className="flex items-center justify-between gap-3 flex-wrap px-5 sm:px-6 py-3.5 border-t border-atlas-border" style={{ paddingBottom: 'max(0.875rem, env(safe-area-inset-bottom))' }}>
                {folder.is_own ? (
                  <>
                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        className="switch"
                        checked={!!folder.is_public}
                        onChange={(e) => setPublic(e.target.checked)}
                      />
                      <span className="flex flex-col">
                        <span className="text-[13.5px] font-medium text-atlas-ink">Публичная папка</span>
                        <span className="text-[12px] text-atlas-ink-3">
                          {folder.is_public ? 'Её видят все, а её тесты в каталоге видны только в ней' : 'Видна только вам'}
                        </span>
                      </span>
                    </label>
                    {confirmDelete ? (
                      <div className="flex items-center gap-2 ml-auto flex-wrap justify-end">
                        <span className="text-[13px] text-atlas-ink-2">Удалить папку? Тесты останутся в каталоге.</span>
                        <button className="btn-secondary btn-sm" onClick={() => setConfirmDelete(false)}>Нет</button>
                        <button className="btn-danger btn-sm" onClick={deleteFolder}>Удалить</button>
                      </div>
                    ) : (
                      <button className="btn-ghost btn-sm ml-auto text-atlas-danger" onClick={() => setConfirmDelete(true)}>
                        <Trash2 size={14} /> Удалить папку
                      </button>
                    )}
                  </>
                ) : folder.is_hidden ? (
                  <>
                    <span className="text-[12.5px] text-atlas-ink-3">Папка скрыта из вашего каталога.</span>
                    <button className="btn-secondary btn-sm ml-auto" onClick={() => setHidden(false)}>
                      <Eye size={14} /> Вернуть в каталог
                    </button>
                  </>
                ) : (
                  <>
                    <span className="text-[12.5px] text-atlas-ink-3">Папка и её тесты пропадут только у вас, поиск их по-прежнему найдёт.</span>
                    <button className="btn-secondary btn-sm ml-auto" onClick={() => setHidden(true)}>
                      <EyeOff size={14} /> Скрыть из каталога
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
      {/* Portal: an ancestor with a transform would shift a fixed overlay. */}
      {createPortal(
        <DragOverlay dropAnimation={outside ? null : { duration: 180, easing: 'ease-out' }} zIndex={60}>
          {dragged && (
            <div className="dnd-ghost h-full">
              <TestCard test={dragged} />
            </div>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}
