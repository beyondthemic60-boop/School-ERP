'use client';
import clsx from 'clsx';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

type Tone = 'ok' | 'bad' | 'info';
const Ctx = createContext<{ show: (msg: string, tone?: Tone) => void }>({ show: () => undefined });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: string; tone: Tone }[]>([]);
  const show = useCallback((msg: string, tone: Tone = 'info') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, msg, tone }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4000);
  }, []);
  return (
    <Ctx.Provider value={{ show }}>
      {children}
      <div aria-live="polite" className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {items.map((t) => (
          <div
            key={t.id}
            role="status"
            className={clsx(
              'max-w-sm rounded-lg px-4 py-3 text-sm font-medium shadow-lg',
              t.tone === 'ok' && 'bg-ok text-white',
              t.tone === 'bad' && 'bg-bad text-white',
              t.tone === 'info' && 'bg-ink text-white',
            )}
          >
            {t.msg}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
