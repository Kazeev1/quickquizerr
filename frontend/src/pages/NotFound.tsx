import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="max-w-[720px] mx-auto px-6 py-[120px] text-center screen-in">
      <div className="metric text-[84px] leading-none text-atlas-accent">404</div>
      <h1 className="text-[28px] sm:text-[40px] leading-tight mt-4 mb-2.5 text-atlas-ink">Страница не найдена</h1>
      <p className="text-atlas-ink-3 mb-6">Возможно, ссылка устарела или была удалена.</p>
      <Link to="/" className="btn-primary"><ArrowLeft size={14} /> На главную</Link>
    </div>
  );
}
