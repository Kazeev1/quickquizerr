import { Link } from 'react-router-dom';
import { Building2, User, Lock, Star, EyeOff, Eye, Play } from 'lucide-react';
import type { Test } from '../types';
import { plural } from './ExamCountPicker';
import { testTypeLabel } from '../lib/questionTypes';
import { MODE_LABEL, progressPercent, resumeUrl } from '../lib/testProgress';

function formatDate(s: string) {
  return new Date(s).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
}

interface Props {
  test: Test;
  featured?: boolean;
  /** Shows the star button when given. */
  onToggleFavorite?: (test: Test) => void;
  /** Shows the hide button (or «Вернуть» for a hidden test) when given. */
  onToggleHidden?: (test: Test) => void;
}

export default function TestCard({ test, featured = false, onToggleFavorite, onToggleHidden }: Props) {
  const isPrivate = test.access_type === 'private';
  const fav = !!test.is_favorite;
  const progress = test.progress;
  const pct = progress ? progressPercent(progress) : 0;
  return (
    <div className="relative h-full">
      <Link to={`/tests/${test.id}`} className="row-link relative h-full overflow-hidden p-[18px] flex flex-col min-h-[200px] group">
        {progress && (
          <div className="progress-hairline" aria-hidden><span style={{ width: `${Math.max(pct, 3)}%` }} /></div>
        )}
        {featured && (
          <div
            className="absolute top-0 right-0 w-[100px] h-[100px] pointer-events-none"
            style={{ background: 'radial-gradient(circle at top right, var(--accent-soft), transparent 70%)' }}
          />
        )}

        {(isPrivate || progress) && (
          <div className="flex justify-end min-h-[24px] mb-2.5">
            {isPrivate && (
              <span className="inline-flex items-center gap-1 self-start text-[12px] text-atlas-ink-2">
                <Lock size={11} /> По ссылке
              </span>
            )}
          </div>
        )}

        <h3 className="font-display font-normal text-[19.5px] leading-[1.22] tracking-[-0.012em] text-atlas-ink mb-3 line-clamp-2 group-hover:text-atlas-accent-2 transition-colors">
          {test.title}
        </h3>

        <div className="mt-auto flex flex-col gap-1.5 text-xs text-atlas-ink-3">
          {test.university && (
            <div className="flex items-center gap-1.5 min-w-0">
              <Building2 size={11} className="shrink-0" />
              <span className="truncate">{test.university}</span>
            </div>
          )}
          <div className="flex items-center gap-1.5 min-w-0">
            <User size={11} className="shrink-0" />
            <span className="truncate">{[formatDate(test.created_at), test.author_name].filter(Boolean).join(' · ')}</span>
          </div>
          <div className={`card-facts flex items-center border-t border-atlas-border pt-2.5 mt-1 text-[12.5px] leading-snug text-atlas-ink-2 ${
            onToggleHidden && onToggleFavorite ? 'has-2' : onToggleHidden || onToggleFavorite ? 'has-1' : ''
          }`}>
            {test.question_count} {plural(test.question_count ?? 0, 'вопрос', 'вопроса', 'вопросов')}, {testTypeLabel(test.question_type)}
          </div>
        </div>
      </Link>
      {onToggleHidden && (
        <button
          type="button"
          onClick={() => onToggleHidden(test)}
          className={`fav-btn absolute bottom-3.5 z-10 ${onToggleFavorite ? 'fav-btn-2nd' : 'right-3.5'} ${test.is_hidden ? 'is-on' : ''}`}
          aria-label={test.is_hidden ? 'Вернуть в каталог' : 'Скрыть из каталога'}
          title={test.is_hidden ? 'Вернуть в каталог' : 'Скрыть из каталога'}
        >
          {test.is_hidden ? <Eye size={15} /> : <EyeOff size={15} />}
        </button>
      )}
      {progress && (
        <Link
          to={resumeUrl(test.id, progress.mode)}
          className="progress-chip absolute top-3.5 left-[18px] z-10"
          title={`${MODE_LABEL[progress.mode]}: отвечено ${progress.answered} из ${progress.total}`}
        >
          <Play size={11} fill="currentColor" />
          Продолжить
          <span className="metric font-medium opacity-80">{pct}%</span>
        </Link>
      )}
      {onToggleFavorite && (
        <button
          type="button"
          onClick={() => onToggleFavorite(test)}
          className={`fav-btn absolute bottom-3.5 right-3.5 z-10 ${fav ? 'is-on' : ''}`}
          aria-pressed={fav}
          aria-label={fav ? 'Убрать из избранного' : 'Добавить в избранное'}
          title={fav ? 'Убрать из избранного' : 'В избранное'}
        >
          <Star key={fav ? 'on' : 'off'} size={15} fill={fav ? 'currentColor' : 'none'} className={fav ? 'fav-pop' : ''} />
        </button>
      )}
    </div>
  );
}
