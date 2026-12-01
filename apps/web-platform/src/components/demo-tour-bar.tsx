'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Copy, Pause, Play, cn } from '@sparktrack/ui';

export interface TourStep {
  id: string;
  label: string;
  headline: string;
  talkingPoint: string;
}

const AUTOPLAY_MS = 12_000;

/**
 * Sticky guided-tour controller for the public demo: step progress, previous /
 * next, keyboard arrows, optional autoplay, a shareable link to the current
 * step, and a clear call to action on the final step.
 */
export function DemoTourBar({
  steps,
  activeId,
  onChange,
  caseName,
  shareUrl,
}: {
  steps: TourStep[];
  activeId: string;
  onChange: (id: string) => void;
  caseName: string;
  shareUrl: string;
}) {
  const index = Math.max(0, steps.findIndex((s) => s.id === activeId));
  const step = steps[index]!;
  const isLast = index === steps.length - 1;
  const [playing, setPlaying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(Date.now());

  // Keyboard: ← / → move between steps (ignored while typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === 'ArrowRight' && index < steps.length - 1) onChange(steps[index + 1]!.id);
      if (e.key === 'ArrowLeft' && index > 0) onChange(steps[index - 1]!.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, steps, onChange]);

  // Autoplay advances every AUTOPLAY_MS and stops at the last step.
  useEffect(() => {
    startRef.current = Date.now();
    setElapsed(0);
    if (!playing) return;
    if (isLast) {
      setPlaying(false);
      return;
    }
    const tick = window.setInterval(() => {
      const e = Date.now() - startRef.current;
      setElapsed(e);
      if (e >= AUTOPLAY_MS) onChange(steps[index + 1]!.id);
    }, 200);
    return () => window.clearInterval(tick);
  }, [playing, index, isLast, steps, onChange]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(false);
  }, []);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: ignore */
    }
  }

  return (
    <div className="no-print fixed inset-x-0 bottom-0 z-40 px-3 pb-3 sm:px-6 md:pr-[210px]" role="region" aria-label="Guided demo tour">
      <div className="mx-auto max-w-[1180px] overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950/95 text-white shadow-[0_20px_60px_-12px_rgba(0,0,0,0.6)] backdrop-blur-xl">
        {/* progress segments */}
        <div className="flex gap-1 px-3 pt-3">
          {steps.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onChange(s.id)}
              aria-label={`Step ${i + 1}: ${s.label}`}
              aria-current={i === index ? 'step' : undefined}
              className="group h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800"
            >
              <span
                className={cn('block h-full rounded-full transition-[width]', i < index ? 'w-full bg-cyan-400' : i === index ? 'bg-cyan-400' : 'w-0')}
                style={i === index ? { width: playing ? `${Math.min(100, (elapsed / AUTOPLAY_MS) * 100)}%` : '100%' } : undefined}
              />
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1" aria-live="polite">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-300">
              Step {index + 1} of {steps.length} · {step.label} · {caseName}
            </p>
            <p className="truncate text-[13px] font-semibold">{step.headline}</p>
            <p className="hidden truncate text-[12px] text-slate-400 md:block">{step.talkingPoint}</p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-[12px] font-semibold text-slate-200 hover:bg-slate-800"
              aria-pressed={playing}
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
              {playing ? 'Pause' : 'Auto-play'}
            </button>
            <button
              type="button"
              onClick={() => void copyLink()}
              className="hidden h-9 items-center gap-1.5 rounded-lg border border-slate-700 px-3 text-[12px] font-semibold text-slate-200 hover:bg-slate-800 sm:inline-flex"
              title="Copy a link to this step"
            >
              {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Share step'}
            </button>
            <button
              type="button"
              disabled={index === 0}
              onClick={() => onChange(steps[index - 1]!.id)}
              className="h-9 rounded-lg border border-slate-700 px-3 text-[12px] font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              ← Back
            </button>
            {isLast ? (
              <>
                <Link href="/auth?mode=register" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 text-[12px] font-bold text-slate-950 hover:bg-cyan-400">
                  Start a learner profile <ArrowRight size={14} />
                </Link>
                <Link href="/contact" className="inline-flex h-9 items-center rounded-lg bg-blue-600 px-3.5 text-[12px] font-bold text-white hover:bg-blue-500">
                  Bring it to your school
                </Link>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onChange(steps[index + 1]!.id)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-[12px] font-bold text-white hover:bg-blue-500"
              >
                Next: {steps[index + 1]!.label} <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
