import { QUESTION_TYPES } from '../lib/questionTypes';
import type { QuestionType } from '../types';

export default function QuestionTypeSelect({ value, onChange, disabled }: {
  value: QuestionType;
  onChange: (type: QuestionType) => void;
  disabled?: boolean;
}) {
  return (
    <select
      className="input text-sm sm:max-w-[220px]"
      value={value}
      disabled={disabled}
      aria-label="Тип вопроса"
      onChange={(e) => onChange(e.target.value as QuestionType)}
    >
      {QUESTION_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
    </select>
  );
}
