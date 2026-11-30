'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { inputCls } from '@/components/ui';

type Opt = { value: string; label: string };
type Field = { key: string; label: string; options?: Opt[]; type?: 'date' };

/**
 * One search box for every column, plus a single "Filters" button that opens the rest.
 * Results update as you type (after a short pause) or as soon as a filter changes; active filters show as removable chips.
 */
export function LeadFilters({ fields, placeholder }: { fields: Field[]; placeholder: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // the panel floats over the list; close it on an outside click or Esc
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const apply = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    startTransition(() => router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false }));
  };

  // keep the box in step when the URL changes elsewhere (stage cards, "Clear all")
  useEffect(() => setQ(params.get('q') ?? ''), [params]);

  const onType = (v: string) => {
    setQ(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => apply({ q: v.trim() || null }), 350);
  };

  const active = fields
    .map((f) => ({ f, v: params.get(f.key) }))
    .filter((x): x is { f: Field; v: string } => !!x.v)
    .map(({ f, v }) => ({ key: f.key, text: `${f.label}: ${f.options?.find((o) => o.value === v)?.label ?? v}` }));

  return (
    <div ref={rootRef} className="relative flex w-full flex-col gap-2 sm:w-auto sm:items-end">
      <div className="flex items-center gap-2">
        <div className="relative">
          <input type="search" value={q} onChange={(e) => onType(e.target.value)} placeholder={placeholder} aria-label="Search leads"
            className={`${inputCls} w-full py-1.5 pl-8 text-xs sm:w-80`} />
          <svg className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path fillRule="evenodd" d="M9 3.5a5.5 5.5 0 1 0 3.4 9.83l3.13 3.14a.75.75 0 1 0 1.06-1.06l-3.13-3.14A5.5 5.5 0 0 0 9 3.5ZM5 9a4 4 0 1 1 8 0 4 4 0 0 1-8 0Z" clipRule="evenodd" />
          </svg>
        </div>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
          className={`whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${open || active.length ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
          Filters{active.length ? ` · ${active.length}` : ''}
        </button>
        {pending && <span className="text-[11px] text-slate-400">…</span>}
      </div>

      {open && (
        <div role="dialog" aria-label="Filters" className="absolute right-0 top-11 z-30 w-[min(34rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-4 shadow-xl shadow-slate-900/10">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-800">Filters</span>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg bg-slate-800 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-900">Done</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
          {fields.map((f) => (
            <label key={f.key} className="text-[11px] font-medium text-slate-600">
              {f.label}
              {f.type === 'date' ? (
                <input type="date" value={params.get(f.key) ?? ''} onChange={(e) => apply({ [f.key]: e.target.value || null })} className={`${inputCls} mt-0.5 py-1 text-xs`} />
              ) : (
                <select value={params.get(f.key) ?? ''} onChange={(e) => apply({ [f.key]: e.target.value || null })} className={`${inputCls} mt-0.5 py-1 text-xs`}>
                  <option value="">Any</option>
                  {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              )}
            </label>
          ))}
          </div>
        </div>
      )}

      {(active.length > 0 || params.get('q')) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {active.map((a) => (
            <button key={a.key} type="button" onClick={() => apply({ [a.key]: null })}
              className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100">
              {a.text} ✕
            </button>
          ))}
          <button type="button" onClick={() => { setQ(''); startTransition(() => router.replace(pathname, { scroll: false })); }}
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-800">Clear all</button>
        </div>
      )}
    </div>
  );
}
