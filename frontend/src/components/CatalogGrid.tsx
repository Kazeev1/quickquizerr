import { useRef, useState, type ReactNode } from 'react';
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
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { createPortal } from 'react-dom';
import { FolderPlus, FolderInput, Pencil } from 'lucide-react';
import type { Test, TestFolder } from '../types';
import TestCard from './TestCard';
import FolderCard from './FolderCard';

/** One card of the grid: a test or a folder. */
export type CatalogItem = { test: Test; folder?: undefined } | { folder: TestFolder; test?: undefined };

interface Props {
  /** Cards in the order they are shown. */
  items: CatalogItem[];
  /** Drag and drop is on: logged-in user, plain catalog view. */
  dnd: boolean;
  featuredId?: number;
  dimmed?: (t: Test) => boolean;
  /** Folder that just got a test: its card gives a short bump. */
  bumpFolderId?: number | null;
  onToggleFavorite: (t: Test) => void;
  onToggleHidden?: (t: Test) => void;
  onOpenFolder: (f: TestFolder) => void;
  onRenameFolder?: (f: TestFolder) => void;
  onDropOnTest: (dragged: Test, target: Test) => void;
  onDropOnFolder: (dragged: Test, folder: TestFolder) => void;
}

const testKey = (id: number) => `test-${id}`;
const folderKey = (id: number) => `folder-${id}`;

// The card under the pointer, never the dragged card itself.
const collision: CollisionDetection = (args) => pointerWithin(args).filter((c) => c.id !== args.active.id);

function DropHint({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <div className="dnd-hint" aria-hidden>
      <span className="dnd-hint-pill">{icon}{label}</span>
    </div>
  );
}

function DraggableTest({
  test, dnd, featured, dimmed, onToggleFavorite, onToggleHidden, swallowClick,
}: {
  test: Test; dnd: boolean; featured: boolean; dimmed: boolean;
  onToggleFavorite: (t: Test) => void; onToggleHidden?: (t: Test) => void; swallowClick: () => boolean;
}) {
  const drag = useDraggable({ id: testKey(test.id), data: { test }, disabled: !dnd });
  const drop = useDroppable({ id: testKey(test.id), data: { test }, disabled: !dnd });
  const setRef = (el: HTMLElement | null) => { drag.setNodeRef(el); drop.setNodeRef(el); };
  const over = drop.isOver && !drag.isDragging;
  return (
    <div
      ref={setRef}
      {...(dnd ? drag.listeners : {})}
      className={`dnd-item relative h-full transition-opacity ${dnd ? 'is-dnd' : ''} ${drag.isDragging ? 'is-source' : ''} ${over ? 'is-target' : ''} ${dimmed ? 'opacity-50' : ''}`}
      onClickCapture={(e) => { if (swallowClick()) { e.preventDefault(); e.stopPropagation(); } }}
      onDragStart={(e) => e.preventDefault()}
      onContextMenu={dnd ? (e) => e.preventDefault() : undefined}
    >
      <TestCard test={test} featured={featured} onToggleFavorite={onToggleFavorite} onToggleHidden={onToggleHidden} />
      {over && <DropHint icon={<FolderPlus size={14} />} label="Создать папку" />}
    </div>
  );
}

function DroppableFolder({
  folder, dnd, bump, onOpen, onRename, swallowClick,
}: {
  folder: TestFolder; dnd: boolean; bump: boolean; onOpen: (f: TestFolder) => void; onRename?: (f: TestFolder) => void; swallowClick: () => boolean;
}) {
  // Only your own folders take tests; a public folder of someone else is read-only.
  const drop = useDroppable({ id: folderKey(folder.id), data: { folder }, disabled: !dnd || !folder.is_own });
  return (
    <div
      ref={drop.setNodeRef}
      className={`dnd-item relative h-full ${drop.isOver ? 'is-target' : ''} ${bump ? 'folder-bump' : ''}`}
      onClickCapture={(e) => { if (swallowClick()) { e.preventDefault(); e.stopPropagation(); } }}
    >
      <FolderCard folder={folder} onOpen={onOpen} />
      {folder.can_rename && onRename && (
        <button
          type="button"
          className="fav-btn fav-btn-sm absolute top-3 right-3 z-10"
          onClick={(e) => { e.stopPropagation(); onRename(folder); }}
          aria-label="Переименовать папку"
          title="Переименовать"
        >
          <Pencil size={15} />
        </button>
      )}
      {drop.isOver && <DropHint icon={<FolderInput size={14} />} label="Добавить в папку" />}
    </div>
  );
}

/**
 * Catalog grid: tests and folders in the given order. With `dnd`, a test card can be dragged
 * (mouse: press and move; touch: hold, then move) onto another test to make a
 * folder, or onto a folder to put it there.
 */
export default function CatalogGrid({
  items, dnd, featuredId, dimmed, bumpFolderId,
  onToggleFavorite, onToggleHidden, onOpenFolder, onRenameFolder, onDropOnTest, onDropOnFolder,
}: Props) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 320, tolerance: 8 } }),
  );
  const [active, setActive] = useState<Test | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  // A drag ends with a click on whatever is under the pointer; don't open it.
  const lastDragEnd = useRef(0);
  const swallowClick = () => Date.now() - lastDragEnd.current < 250;

  const onStart = (e: DragStartEvent) => {
    setActive((e.active.data.current?.test as Test) ?? null);
    navigator.vibrate?.(12);
  };
  const onOver = (e: DragOverEvent) => setOverId(e.over ? String(e.over.id) : null);
  const finish = () => { setActive(null); setOverId(null); lastDragEnd.current = Date.now(); };
  const onEnd = (e: DragEndEvent) => {
    const dragged = e.active.data.current?.test as Test | undefined;
    const target = e.over?.data.current as { test?: Test; folder?: TestFolder } | undefined;
    finish();
    if (!dragged || !target) return;
    if (target.folder) onDropOnFolder(dragged, target.folder);
    else if (target.test && target.test.id !== dragged.id) onDropOnTest(dragged, target.test);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onStart}
      onDragOver={onOver}
      onDragEnd={onEnd}
      onDragCancel={finish}
      autoScroll={{ threshold: { x: 0, y: 0.12 } }}
    >
      <div className={`grid gap-3.5 mt-[18px] grid-cols-[repeat(auto-fill,minmax(300px,1fr))] ${active ? 'is-dragging' : ''}`}>
        {items.map(({ test, folder }) => (folder ? (
          <DroppableFolder
            key={`f${folder.id}`}
            folder={folder}
            dnd={dnd}
            bump={bumpFolderId === folder.id}
            onOpen={onOpenFolder}
            onRename={onRenameFolder}
            swallowClick={swallowClick}
          />
        ) : (
          <DraggableTest
            key={test.id}
            test={test}
            dnd={dnd}
            featured={test.id === featuredId}
            dimmed={!!dimmed?.(test)}
            onToggleFavorite={onToggleFavorite}
            onToggleHidden={onToggleHidden}
            swallowClick={swallowClick}
          />
        )))}
      </div>
      {/* Portal: an ancestor with a transform would shift a fixed overlay. */}
      {createPortal(
        <DragOverlay dropAnimation={overId ? null : { duration: 180, easing: 'ease-out' }}>
          {active && (
            <div className={`dnd-ghost h-full ${overId ? 'is-over' : ''}`}>
              <TestCard test={active} />
            </div>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}
