import { useId, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { Question } from '../types';
import MathText, { QuestionPictures } from './MathText';

/** A question in the list of a test. Its options and right answers stay hidden until it is opened. */
export default function QuestionRow({ question, number, label }: {
  question: Question;
  number: number;
  label?: { text: string; cls: string } | null;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        className="w-full min-h-[48px] flex gap-3 text-sm text-left items-start px-4 py-3 hover:bg-atlas-bg-elev transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-atlas-accent"
      >
        <span className="num-badge">{number}</span>
        <span className={`min-w-0 flex-1 pt-0.5 break-words ${open ? 'text-atlas-ink whitespace-pre-line' : 'text-atlas-ink-2 line-clamp-2'}`}>
          <MathText text={question.text} pictures={open ? 'none' : 'label'} />
        </span>
        {label && <span className={`shrink-0 pt-0.5 text-[12.5px] font-medium ${label.cls}`}>{label.text}</span>}
        <ChevronDown
          size={16}
          aria-hidden
          className={`shrink-0 mt-1 text-atlas-ink-3 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
        />
      </button>
      <div id={panelId} hidden={!open} className="px-4 pb-4">
        {open && <QuestionPictures text={question.text} />}
        {open && <QuestionOptions question={question} />}
      </div>
    </div>
  );
}

type Content = Pick<Question, 'type' | 'options'> & { correct_answers?: number[] };

/** The options with the right ones marked, or the accepted answers of a typed question. */
export function QuestionOptions({ question }: { question: Content }) {
  const isText = question.type === 'text';
  return (
    <ul className="m-0 p-0 list-none space-y-1.5 text-sm" aria-label={isText ? 'Правильный ответ' : 'Варианты ответа'}>
      {question.options.map((option, i) => {
        // Every accepted answer of a typed question is right; the first one is the main
        const correct = isText || !!question.correct_answers?.includes(i);
        return (
          <li
            key={i}
            className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 ${
              correct
                ? 'border-atlas-success bg-atlas-success-soft text-atlas-success'
                : 'border-atlas-border text-atlas-ink-2'
            }`}
          >
            <span className="shrink-0 w-4 h-5 flex items-center" aria-hidden>
              {correct && <Check size={16} />}
            </span>
            <span className="min-w-0 flex-1 break-words">
              {isText && i > 0 && <span className="text-atlas-ink-2">Тоже верно: </span>}
              <MathText text={option} pictures="inline" />
              {correct && !isText && <span className="sr-only"> (правильный ответ)</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
