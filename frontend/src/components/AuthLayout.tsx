import { ReactNode } from 'react';
import Logo from './Logo';

const FEATURES = [
  ['01', 'Тест из файла', 'PDF, DOC, DOCX или TXT: ИИ извлечёт вопросы и подберёт ответы.'],
  ['02', 'Три режима', 'Обучение, быстрый тест на 30 вопросов и экзамен.'],
  ['03', 'Объяснения', 'ИИ объяснит ответ и ответит на вопрос по теме.'],
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="screen-in min-h-[calc(100vh-60px)] grid lg:grid-cols-2">
      <div className="flex items-center justify-center px-6 sm:px-8 py-12">
        <div className="w-full max-w-[380px]">{children}</div>
      </div>

      <aside className="hidden lg:flex relative overflow-hidden flex-col justify-between bg-atlas-bg-elev border-l border-atlas-border px-14 py-12">
        <div
          className="absolute -top-10 -right-10 w-[280px] h-[280px] pointer-events-none"
          style={{ background: 'radial-gradient(circle, var(--accent-soft), transparent 65%)' }}
        />
        <div className="relative"><Logo size={20} /></div>

        <div className="relative">
          <div className="eyebrow mb-4">Atlas</div>
          <p className="font-display italic text-[28px] leading-[1.32] tracking-[-0.012em] text-atlas-ink max-w-[480px] m-0">
            Подготовка проще вместе с Atlas. Создавайте тесты по базам вопросов за один клик.
          </p>
        </div>

        <div className="relative grid gap-5">
          {FEATURES.map(([n, title, body]) => (
            <div key={n} className="flex gap-4">
              <span className="metric text-xs text-atlas-accent pt-0.5">{n}</span>
              <div>
                <div className="text-[13px] font-medium text-atlas-ink">{title}</div>
                <div className="text-[12.5px] text-atlas-ink-3 mt-0.5">{body}</div>
              </div>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
