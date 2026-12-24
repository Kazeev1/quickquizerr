import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import '@fontsource/public-sans/400.css';
import '@fontsource/public-sans/700.css';
import './platonus.css';
import type { ExamViewProps } from './types';
import MathText from '../components/MathText';

// Дизайн «Platonus»: раскладка, шрифт и цвета как на экране тестирования Platonus.
// Имя, фото и логотипы с оригинала не используются: вместо них ник и аватар-заглушка.

/** Оценка времени на экзамен — как в выборе количества вопросов (≈40 с на вопрос). */
const SECONDS_PER_QUESTION = 40;

const two = (n: number) => String(n).padStart(2, '0');
const clock = (s: number) => `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;

export default function PlatonusExam(p: ExamViewProps) {
  const {
    test, questions, current, onGo, answers, onAnswer, typed, onType, elapsed,
    onSubmit, submitting, username, registerOption, saveIndicator, resumedAt, onDismissResumed, themePicker,
  } = p;
  const [showAll, setShowAll] = useState(false);
  const blockRefs = useRef<(HTMLDivElement | null)[]>([]);

  const total = questions.length;
  const isDone = (i: number) => (questions[i].type === 'text' ? !!typed[i]?.trim() : (answers[i] || []).length > 0);
  const answered = questions.filter((_, i) => isDone(i)).length;
  const limit = Math.max(60, Math.round((total * SECONDS_PER_QUESTION) / 60) * 60);
  const left = limit - elapsed;
  const overtime = left < 0;
  const q = questions[current];
  const initial = (username.trim()[0] || '?').toUpperCase();

  const go = (i: number) => {
    onGo(i);
    if (showAll) blockRefs.current[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const options = (qi: number, register: boolean) => {
    const question = questions[qi];
    const sel = answers[qi] || [];
    const isMultiple = question.type === 'multiple';
    if (question.type === 'text') {
      return (
        <input
          className="pl-input"
          value={typed[qi] || ''}
          onChange={(e) => onType(qi, e.target.value)}
          onFocus={() => { if (showAll) onGo(qi); }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (qi < total - 1) go(qi + 1);
          }}
          maxLength={300}
          placeholder="Введите ответ"
          aria-label="Ваш ответ"
          autoComplete="off"
          spellCheck={false}
        />
      );
    }
    return (
      <div className="pl-options" role={isMultiple ? 'group' : 'radiogroup'}>
        {question.options.map((opt, oi) => {
          const on = sel.includes(oi);
          return (
            <button
              key={oi}
              type="button"
              ref={register ? (el) => registerOption(oi, el) : undefined}
              role={isMultiple ? 'checkbox' : 'radio'}
              aria-checked={on}
              className={`pl-option${on ? ' is-on' : ''}`}
              onClick={() => { onAnswer(qi, oi); if (showAll) onGo(qi); }}
            >
              <span className={isMultiple ? 'pl-check' : 'pl-radio'} aria-hidden="true" />
              <span className="pl-option-text"><MathText text={opt} pictures="inline" /></span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="pl-root">
      <div className="pl-wrap">
        {/* Шапка: кто сдаёт, что сдаёт и сколько осталось */}
        <section className="pl-card pl-head">
          <div className="pl-picker">{themePicker}</div>
          <div className="pl-name">{username}</div>
          <div className="pl-head-row">
            <div className="pl-person">
              <div className="pl-avatar" aria-hidden="true">{initial}</div>
              <ul className="pl-meta">
                <li>
                  <IconBook />
                  <span>Дисциплина: <b>{test.title}</b></span>
                </li>
                <li>
                  <IconClock />
                  <span>Время тестирования: <b>{Math.round(limit / 60)} мин.</b></span>
                </li>
                <li>
                  <IconList />
                  <span>Вид контроля: <b>Экзамен</b></span>
                </li>
              </ul>
            </div>
            <div className="pl-timer">
              <div className="pl-timer-label">{overtime ? 'Время вышло, прошло сверх' : 'До завершения осталось'}</div>
              <div className={`pl-timer-value${overtime ? ' is-over' : ''}`} aria-live="off">
                {overtime ? `+${clock(-left)}` : clock(left)}
              </div>
              <div className="pl-timer-count">Вы ответили на {answered} из {total}</div>
              <button type="button" className="pl-btn pl-btn-primary" onClick={() => setShowAll((s) => !s)}>
                {showAll ? 'Показать по одному' : 'Показать все вопросы'}
              </button>
            </div>
          </div>
        </section>

        {resumedAt !== null && (
          <div className="pl-alert">
            <span>Продолжаем с вопроса № {resumedAt + 1}. Ответы и время сохранены.</span>
            <button type="button" onClick={onDismissResumed} aria-label="Скрыть"><X size={14} /></button>
          </div>
        )}

        {/* Вопрос */}
        <section className="pl-card pl-body">
          {!showAll ? (
            <>
              <div className="pl-nav">
                <button
                  type="button"
                  className="pl-arrow"
                  onClick={() => go(current - 1)}
                  disabled={current === 0}
                  aria-label="Предыдущий вопрос"
                >
                  <Chevron dir="left" />
                </button>
                <label className="pl-select">
                  <span>Вопрос № {current + 1}</span>
                  <Chevron dir="down" />
                  <select value={current} onChange={(e) => go(Number(e.target.value))} aria-label="Перейти к вопросу">
                    {questions.map((_, i) => (
                      <option key={i} value={i}>
                        Вопрос № {i + 1}{isDone(i) ? ' ✓' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="pl-arrow"
                  onClick={() => go(current + 1)}
                  disabled={current >= total - 1}
                  aria-label="Следующий вопрос"
                >
                  <Chevron dir="right" />
                </button>
              </div>
              <div className="pl-question" role="heading" aria-level={2}><MathText text={q.text} /></div>
              {options(current, true)}
            </>
          ) : (
            questions.map((question, qi) => (
              <div key={question.id} ref={(el) => { blockRefs.current[qi] = el; }} className="pl-block">
                <div className="pl-block-num">Вопрос № {qi + 1}</div>
                <div className="pl-question" role="heading" aria-level={2}><MathText text={question.text} /></div>
                {options(qi, false)}
              </div>
            ))
          )}

          <div className="pl-bottom">
          <div className="pl-squares" aria-label="Вопросы">
            {questions.map((_, i) => {
              const done = isDone(i);
              const cls = i === current ? ' is-current' : done ? ' is-done' : '';
              return (
                <button
                  key={i}
                  type="button"
                  className={`pl-square${cls}`}
                  onClick={() => go(i)}
                  aria-current={i === current ? 'true' : undefined}
                  aria-label={`Вопрос ${i + 1}${done ? ', отвечен' : ''}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <button type="button" className="pl-btn pl-btn-finish" onClick={onSubmit} disabled={submitting}>
            {submitting ? 'Сохранение…' : 'Завершить тестирование'}
          </button>
          </div>
        </section>

        <footer className="pl-footer">
          <div>©Atlas · режим экзамена</div>
          <div className="pl-save">{saveIndicator}</div>
        </footer>
      </div>
    </div>
  );
}

function Chevron({ dir }: { dir: 'left' | 'right' | 'down' }) {
  const [box, d] = dir === 'left' ? ['0 0 8 14', 'M6.8 1.2 1.2 7l5.6 5.8']
    : dir === 'right' ? ['0 0 8 14', 'M1.2 1.2 6.8 7l-5.6 5.8']
    : ['0 0 12 7', 'M1 1l5 5 5-5'];
  return (
    <svg className="pl-chev" viewBox={box} aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconBook() {
  return (
    <svg className="pl-ico" viewBox="0 0 14 16" aria-hidden="true">
      <path fill="currentColor" d="M2.5 0h10A1.5 1.5 0 0 1 14 1.5v11c0 .5-.3.9-.7 1v1.3c.4.1.7.4.7.7 0 .3-.3.5-.6.5H2.5A2.5 2.5 0 0 1 0 13.5v-11A2.5 2.5 0 0 1 2.5 0Zm0 12a1.5 1.5 0 0 0 0 3H12v-3H2.5ZM4 3.2v1.3h7V3.2H4Zm0 2.6v1.3h7V5.8H4Z" />
    </svg>
  );
}

function IconClock() {
  return (
    <svg className="pl-ico" viewBox="0 0 16 16" aria-hidden="true">
      <path fill="currentColor" d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0Zm-.8 3.5v5.1l3.8 2.3.8-1.3-3.1-1.8V3.5H7.2Z" />
    </svg>
  );
}

function IconList() {
  return (
    <svg className="pl-ico" viewBox="0 0 16 16" aria-hidden="true">
      <path fill="currentColor" d="M0 2h2.2v2.2H0V2Zm4 .4h12v1.4H4V2.4ZM0 6.9h2.2v2.2H0V6.9Zm4 .4h12v1.4H4V7.3Zm-4 4.5h2.2V14H0v-2.2Zm4 .4h12v1.4H4v-1.4Z" />
    </svg>
  );
}
