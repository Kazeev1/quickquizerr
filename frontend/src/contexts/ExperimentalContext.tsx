import { createContext, useContext, useEffect, useState } from 'react';

/**
 * «Экспериментальные функции» — a per-device opt-in for unfinished features.
 * Stored in localStorage so it survives reloads; synced across open tabs.
 *
 * To put a feature behind the flag:
 *   const { enabled } = useExperimental();
 *   {enabled && <NewThing />}
 */
const STORAGE_KEY = 'experimental';

interface ExperimentalContextValue {
  enabled: boolean;
  setEnabled: (v: boolean) => void;
}

const ExperimentalContext = createContext<ExperimentalContextValue>({ enabled: false, setEnabled: () => {} });

function read(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function ExperimentalProvider({ children }: { children: React.ReactNode }) {
  const [enabled, setEnabledState] = useState<boolean>(read);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setEnabledState(read());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    document.documentElement.toggleAttribute('data-experimental', enabled);
  }, [enabled]);

  const setEnabled = (v: boolean) => {
    setEnabledState(v);
    try {
      if (v) localStorage.setItem(STORAGE_KEY, '1');
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* private mode: keep it for this session only */
    }
  };

  return <ExperimentalContext.Provider value={{ enabled, setEnabled }}>{children}</ExperimentalContext.Provider>;
}

export const useExperimental = () => useContext(ExperimentalContext);
