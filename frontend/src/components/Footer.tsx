import Logo from './Logo';

export default function Footer() {
  return (
    <footer className="mt-20 border-t border-atlas-border pt-10 pb-[calc(3.5rem+env(safe-area-inset-bottom))]">
      <div className="container-atlas flex flex-col items-center gap-1.5 text-[13px] text-atlas-ink-3">
        <div className="mb-2 opacity-80"><Logo size={16} /></div>
        <div className="text-atlas-ink-2 font-medium">Created by — Kazeev Danil</div>
        <div>Student of IITU</div>
        <div className="flex gap-4 mt-1.5">
          <a href="https://t.me/Daneelll" target="_blank" rel="noreferrer" className="link">Telegram</a>
          <a href="mailto:Kazeev2006@gmail.com" className="link">Email</a>
        </div>
      </div>
    </footer>
  );
}
