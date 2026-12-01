'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Moon, Search, Sun, cn } from '@sparktrack/ui';
import { CONSOLE_ROLES, GLOBAL_COMMANDS, type ConsoleRole } from './nav-config';

interface PaletteEntry {
  id: string;
  label: string;
  group: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

export function CommandPalette({
  open,
  onClose,
  role,
  theme,
  onToggleTheme,
}: {
  open: boolean;
  onClose: () => void;
  role: ConsoleRole;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const entries = useMemo<PaletteEntry[]>(() => {
    const go = (href: string) => () => {
      router.push(href);
      onClose();
    };
    const nav = CONSOLE_ROLES[role].sections.flatMap((s) =>
      s.items.map((i) => ({ id: i.href, label: i.label, group: s.title, hint: i.hint, icon: i.icon, run: go(i.href) })),
    );
    const global = GLOBAL_COMMANDS.map((i) => ({ id: `g:${i.href}`, label: i.label, group: 'Go to', icon: i.icon, run: go(i.href) }));
    const actions: PaletteEntry[] = [
      {
        id: 'theme',
        label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        group: 'Preferences',
        icon: theme === 'dark' ? Sun : Moon,
        run: () => {
          onToggleTheme();
          onClose();
        },
      },
    ];
    return [...nav, ...actions, ...global];
  }, [role, theme, router, onClose, onToggleTheme]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => `${e.label} ${e.group} ${e.hint ?? ''}`.toLowerCase().includes(q));
  }, [entries, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => setIndex(0), [query]);

  if (!open) return null;

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      results[index]?.run();
    }
  }

  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Command palette">
      <button type="button" className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" aria-label="Close" onClick={onClose} />
      <div
        className="relative w-full max-w-xl overflow-hidden rounded-xl border border-[var(--console-border)] bg-[var(--console-surface)] text-[var(--console-text)] shadow-2xl"
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-[var(--console-border)] px-4">
          <Search className="h-4 w-4 text-[var(--console-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a page or action…"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--console-muted)]"
            aria-label="Search commands"
            role="combobox"
            aria-expanded="true"
            aria-controls="console-palette-list"
            aria-activedescendant={results[index] ? `cmd-${index}` : undefined}
          />
          <span className="console-kbd">Esc</span>
        </div>
        <ul id="console-palette-list" role="listbox" className="console-scroll max-h-[360px] overflow-y-auto p-2">
          {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-[var(--console-muted)]">No matches for “{query}”.</li>}
          {results.map((r, i) => {
            const header = r.group !== lastGroup ? r.group : null;
            lastGroup = r.group;
            const Icon = r.icon;
            return (
              <li key={r.id} role="presentation">
                {header && <p className="px-3 pb-1 pt-2.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--console-muted)]">{header}</p>}
                <button
                  id={`cmd-${i}`}
                  type="button"
                  role="option"
                  aria-selected={i === index}
                  onMouseEnter={() => setIndex(i)}
                  onClick={r.run}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px]',
                    i === index ? 'bg-blue-600 text-white' : 'hover:bg-[var(--console-surface-2)]',
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0 opacity-80" />
                  <span className="flex-1 font-medium">{r.label}</span>
                  {r.hint && <span className={cn('hidden text-[11px] sm:inline', i === index ? 'text-blue-100' : 'text-[var(--console-muted)]')}>{r.hint}</span>}
                  {i === index && <ArrowRight className="h-3.5 w-3.5" />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-[var(--console-border)] px-4 py-2 text-[11px] text-[var(--console-muted)]">
          <span><span className="console-kbd">↑</span> <span className="console-kbd">↓</span> navigate</span>
          <span><span className="console-kbd">Enter</span> open</span>
          <span className="ml-auto">SparkTrack Console</span>
        </div>
      </div>
    </div>
  );
}
