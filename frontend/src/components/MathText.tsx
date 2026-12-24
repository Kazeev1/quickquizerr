import { Fragment, useId, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { MathSpan, splitMath, useKatex } from './RichText';

/** Картинка вопроса в тексте: [Рисунок 1a2b3c4d5e6f: описание]. Без кода картинки нет, остаётся описание. */
const PICTURE_RE = /\s*\[Рисунок ([0-9a-f]{12}):\s*([^\]]*)\]\s*/g;
const pictureUrl = (id: string) => `/api/pictures/${id}`;

/**
 * Как показать картинку:
 *   button  кнопка «Показать картинку» (вопрос);
 *   inline  сразу картинкой (вариант ответа: он сам кнопка, и выбирать надо по картинке);
 *   label   пометка «с картинкой» (строка списка или ссылка);
 *   none    ничего: рядом стоит QuestionPictures.
 */
type PictureMode = 'button' | 'inline' | 'label' | 'none';

/**
 * Текст вопроса или варианта: рисует формулы \( … \), \[ … \], $$ … $$ и картинки, остальное остаётся как есть.
 * Markdown здесь не разбирается: «*» и «_» в вопросах бывают частью кода и ответов.
 * Формула без текста вокруг (обычно вариант ответа) рисуется крупнее: дробь в строке мелкая.
 */
export default function MathText({ text, pictures = 'button' }: { text: string; pictures?: PictureMode }) {
  const source = String(text ?? '');
  // split с двумя группами: текст, код, описание, текст, код, описание, … текст
  const parts = source.split(PICTURE_RE);
  const katex = useKatex(splitMath(source).some((t) => t.kind === 'math'));
  const out = [];
  for (let i = 0; i < parts.length; i += 3) {
    const tokens = splitMath(parts[i]);
    out.push(
      <Fragment key={i}>
        {tokens.map((t, k) => (t.kind === 'text'
          ? t.value
          : <MathSpan key={k} tex={tokens.length === 1 ? `\\displaystyle ${t.value}` : t.value} display={false} katex={katex} className={`math-text${t.value.length > 40 ? ' is-long' : ''}`} />))}
      </Fragment>
    );
    if (i + 1 < parts.length) {
      out.push(<Picture key={`${parts[i + 1]}-${i}`} id={parts[i + 1]} about={parts[i + 2]} mode={pictures} />);
      if (parts[i + 3]) out.push(' ');
    }
  }
  return <>{out}</>;
}

/** Только картинки из текста, если сам текст стоит внутри кнопки. */
export function QuestionPictures({ text }: { text: string }) {
  const found = [...text.matchAll(PICTURE_RE)];
  if (found.length === 0) return null;
  return <div className="mb-3">{found.map((m, i) => <Picture key={i} id={m[1]} about={m[2]} mode="button" />)}</div>;
}

function Picture({ id, about, mode }: { id: string; about: string; mode: PictureMode }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const panelId = useId();
  if (mode === 'none') return null;
  if (mode === 'label') return <span className="text-atlas-ink-2"> (с картинкой)</span>;
  // Картинка не загрузилась: описание лучше, чем ничего
  if (failed) return <span> [Рисунок: {about}]</span>;
  const image = <img src={pictureUrl(id)} alt={about} className="q-picture" onError={() => setFailed(true)} />;
  if (mode === 'inline') return <span className="q-picture-inline">{image}</span>;
  return (
    <span className="q-picture-block">
      <button type="button" className="q-picture-btn" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)}>
        <ImageIcon size={16} aria-hidden /> {open ? 'Скрыть картинку' : 'Показать картинку'}
      </button>
      {open && (
        <a id={panelId} href={pictureUrl(id)} target="_blank" rel="noreferrer" title="Открыть крупно" className="q-picture-link">{image}</a>
      )}
    </span>
  );
}

/** Есть ли в тексте то, что в поле ввода выглядит не так, как увидит студент. */
export const needsPreview = (text: string) => splitMath(text).some((t) => t.kind === 'math') || text.search(PICTURE_RE) !== -1;
