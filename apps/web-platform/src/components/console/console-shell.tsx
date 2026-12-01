'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Bell,
  ChevronLeft,
  LogOut,
  Menu,
  Moon,
  PanelLeft,
  Search,
  Sparkles,
  Sun,
  WifiOff,
  cn,
} from '@sparktrack/ui';
import { createClient } from '../../lib/supabase/client';
import { CommandPalette } from './command-palette';
import { CONSOLE_ROLES, type ConsoleNavItem, type ConsoleRole } from './nav-config';

const THEME_KEY = 'st-console-theme';
const COLLAPSE_KEY = 'st-console-collapsed';

function isItemActive(item: ConsoleNavItem, pathname: string, search: URLSearchParams) {
  const [path, query] = item.href.split('?');
  if (path !== pathname) return false;
  if (!query) return true;
  const want = new URLSearchParams(query);
  for (const [k, v] of want) {
    const have = search.get(k);
    // The first tab is the default when no tab is selected.
    if (have === null && k === 'tab' && v === 'overview') continue;
    if (have !== v) return false;
  }
  return true;
}

export function ConsoleShell({ role, children }: { role: ConsoleRole; children: ReactNode }) {
  const config = CONSOLE_ROLES[role];
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();

  const [theme, setTheme] = useState<'dark' | 'light'>(config.defaultTheme);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [email, setEmail] = useState<string | null>(null);

  // Restore per-role preferences.
  useEffect(() => {
    const saved = window.localStorage.getItem(`${THEME_KEY}:${role}`);
    if (saved === 'dark' || saved === 'light') setTheme(saved);
    setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === '1');
  }, [role]);

  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => setEmail(data.session?.user?.email ?? null)).catch(() => null);
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setEmail(s?.user?.email ?? null));
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      sub.subscription.unsubscribe();
    };
  }, []);

  // ⌘K / Ctrl+K opens the command palette; "/" focuses search when not typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? '');
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => setMobileOpen(false), [pathname, search]);

  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next = t === 'dark' ? 'light' : 'dark';
      window.localStorage.setItem(`${THEME_KEY}:${role}`, next);
      return next;
    });
  }, [role]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      window.localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      return !c;
    });
  }, []);

  const activeItem = useMemo(() => {
    for (const s of config.sections) for (const i of s.items) if (isItemActive(i, pathname, search)) return i;
    return null;
  }, [config, pathname, search]);

  async function signOut() {
    await createClient().auth.signOut();
    router.push('/auth?mode=signin');
  }

  const sidebar = (
    <nav aria-label={`${config.product} navigation`} className="flex h-full flex-col">
      <div className={cn('flex h-14 items-center gap-2.5 border-b border-white/5 px-4', collapsed && 'lg:justify-center lg:px-0')}>
        <Link href="/" className="flex items-center gap-2.5" aria-label="SparkTrack home">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-blue-500 to-cyan-400 text-white shadow-[0_0_18px_rgba(59,130,246,0.45)]">
            <Sparkles size={16} strokeWidth={2.4} aria-hidden="true" />
          </span>
          <span className={cn('leading-tight', collapsed && 'lg:hidden')}>
            <span className="block text-[13px] font-extrabold tracking-tight text-white">sparktrack</span>
            <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] text-cyan-300/80">{config.product}</span>
          </span>
        </Link>
      </div>

      <div className="console-scroll flex-1 overflow-y-auto px-2.5 py-4">
        {config.sections.map((section) => (
          <div key={section.title} className="mb-5">
            <p className={cn('mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500', collapsed && 'lg:hidden')}>
              {section.title}
            </p>
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isItemActive(item, pathname, search);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      title={collapsed ? item.label : undefined}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors',
                        active
                          ? 'bg-[var(--console-sidebar-active)] text-white'
                          : 'text-slate-400 hover:bg-[var(--console-sidebar-hover)] hover:text-slate-100',
                        collapsed && 'lg:justify-center lg:px-0',
                      )}
                    >
                      {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-cyan-400" aria-hidden="true" />}
                      <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-cyan-300' : 'text-slate-500 group-hover:text-slate-300')} />
                      <span className={cn('truncate', collapsed && 'lg:hidden')}>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>

      <div className={cn('border-t border-white/5 p-3', collapsed && 'lg:px-1.5')}>
        <div className={cn('flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] text-slate-400', collapsed && 'lg:justify-center')}>
          <span className={cn('h-2 w-2 shrink-0 rounded-full', online ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-amber-400')} aria-hidden="true" />
          <span className={cn(collapsed && 'lg:hidden')}>{online ? 'All systems connected' : 'Offline — changes queued'}</span>
        </div>
        <button
          type="button"
          onClick={toggleCollapsed}
          className="mt-1 hidden w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-slate-500 hover:bg-[var(--console-sidebar-hover)] hover:text-slate-200 lg:flex"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <ChevronLeft className={cn('h-4 w-4 transition-transform', collapsed && 'rotate-180')} />
          <span className={cn(collapsed && 'lg:hidden')}>Collapse</span>
        </button>
      </div>
    </nav>
  );

  return (
    <div data-console-theme={theme} className="console-root min-h-screen">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 hidden bg-[var(--console-sidebar)] transition-[width] duration-200 lg:block',
          collapsed ? 'w-[64px]' : 'w-[244px]',
        )}
      >
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button type="button" className="absolute inset-0 bg-black/60" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[260px] bg-[var(--console-sidebar)] shadow-2xl">{sidebar}</aside>
        </div>
      )}

      <div className={cn('transition-[padding] duration-200', collapsed ? 'lg:pl-[64px]' : 'lg:pl-[244px]')}>
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-[var(--console-border)] bg-[var(--console-surface)]/85 px-3 backdrop-blur-xl sm:px-5">
          <button
            type="button"
            className="grid h-9 w-9 place-items-center rounded-lg text-[var(--console-muted)] hover:bg-[var(--console-surface-2)] lg:hidden"
            aria-label="Open navigation"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </button>
          <button
            type="button"
            className="hidden h-9 w-9 place-items-center rounded-lg text-[var(--console-muted)] hover:bg-[var(--console-surface-2)] lg:grid"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={toggleCollapsed}
          >
            <PanelLeft className="h-[18px] w-[18px]" />
          </button>

          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-[13px] sm:flex">
            <span className="text-[var(--console-muted)]">{config.workspace}</span>
            <span className="text-[var(--console-muted)]">/</span>
            <span className="truncate font-semibold">{activeItem?.label ?? config.product}</span>
          </nav>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="ml-auto flex h-9 w-full max-w-[340px] items-center gap-2 rounded-lg border border-[var(--console-border)] bg-[var(--console-surface-2)] px-3 text-left text-[13px] text-[var(--console-muted)] transition hover:border-blue-500/50"
            aria-label="Search or jump to (Ctrl+K)"
          >
            <Search className="h-4 w-4 shrink-0" />
            <span className="flex-1 truncate">Search or jump to…</span>
            <span className="console-kbd hidden sm:inline-flex">Ctrl K</span>
          </button>

          {!online && (
            <span className="hidden items-center gap-1.5 rounded-md bg-amber-500/15 px-2 py-1 text-[11px] font-bold text-amber-500 md:flex">
              <WifiOff className="h-3.5 w-3.5" /> Offline
            </span>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[var(--console-muted)] hover:bg-[var(--console-surface-2)] hover:text-[var(--console-text)]"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          >
            {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>
          <button
            type="button"
            className="relative hidden h-9 w-9 shrink-0 place-items-center rounded-lg text-[var(--console-muted)] hover:bg-[var(--console-surface-2)] sm:grid"
            aria-label="Notifications"
          >
            <Bell className="h-[18px] w-[18px]" />
          </button>

          {email ? (
            <div className="flex shrink-0 items-center gap-2 border-l border-[var(--console-border)] pl-3">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 text-xs font-bold uppercase text-white" aria-hidden="true">
                {email.slice(0, 1)}
              </span>
              <span className="hidden max-w-[160px] truncate text-[12px] font-medium xl:block">{email}</span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="grid h-8 w-8 place-items-center rounded-lg text-[var(--console-muted)] hover:bg-[var(--console-surface-2)] hover:text-red-500"
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Link
              href="/auth?mode=signin"
              className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-[12px] font-bold text-white hover:bg-blue-500"
            >
              Sign in
            </Link>
          )}
        </header>

        <div className="console-content">{children}</div>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        role={role}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    </div>
  );
}
