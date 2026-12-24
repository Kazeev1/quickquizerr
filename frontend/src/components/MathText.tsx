import { MathSpan, splitMath, useKatex } from './RichText';

/**
 * Текст вопроса или варианта: формулы \( … \), \[ … \] и $$ … $$ рисуются, остальное остаётся как есть.
 * Markdown здесь не разбирается: «*» и «_» в вопросах бывают частью кода и ответов.
 * Формула без текста вокруг (обычно вариант ответа) рисуется крупнее: дробь в строке мелкая.
 */
export default function MathText({ text }: { text: string }) {
  const tokens = splitMath(String(text ?? ''));
  const katex = useKatex(tokens.some((t) => t.kind === 'math'));
  return (
    <>
      {tokens.map((t, i) => (t.kind === 'text'
        ? t.value
        : <MathSpan key={i} tex={tokens.length === 1 ? `\\displaystyle ${t.value}` : t.value} display={false} katex={katex} className={`math-text${t.value.length > 40 ? ' is-long' : ''}`} />))}
    </>
  );
}

/** Есть ли в тексте формула, которую стоит показать нарисованной рядом с полем ввода. */
export const hasMath = (text: string) => splitMath(text).some((t) => t.kind === 'math');
