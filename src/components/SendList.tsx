'use client';

import { useState } from 'react';

type Row = { id: number; name: string; message: string; links: { who: string; href: string }[] };

/**
 * WhatsApp/SMS send list: one tap opens the app with the message typed; tapping also ticks the lead.
 * Lives inside an ActionForm, so the ticked boxes (name="lead") are recorded on submit.
 */
export function SendList({ rows, channel }: { rows: Row[]; channel: string }) {
  const [done, setDone] = useState<Set<number>>(new Set());
  const tick = (id: number, on = true) => setDone((d) => { const n = new Set(d); if (on) n.add(id); else n.delete(id); return n; });
  return (
    <div className="space-y-2">
      <div className="sticky top-14 z-10 flex items-center justify-between rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs backdrop-blur">
        <span><b>{done.size}</b> of {rows.length} sent</span>
        <span className="text-slate-500">Tap a {channel} button, press send in {channel}, come back for the next.</span>
      </div>
      {rows.map((r) => (
        <div key={r.id} className={`flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-start ${done.has(r.id) ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white'}`}>
          <label className="flex min-w-[10rem] items-center gap-2 text-sm font-semibold text-slate-800">
            <input type="checkbox" name="lead" value={r.id} checked={done.has(r.id)} onChange={(e) => tick(r.id, e.target.checked)} />
            {r.name}
          </label>
          <p className="flex-1 whitespace-pre-line text-xs text-slate-600">{r.message}</p>
          <div className="flex flex-wrap gap-1.5">
            {r.links.map((l) => (
              <a key={l.who} href={l.href} target="_blank" rel="noopener noreferrer" onClick={() => tick(r.id)}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white ${channel === 'WhatsApp' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-600 hover:bg-amber-700'}`}>
                {channel} · {l.who}
              </a>
            ))}
            {!r.links.length && <span className="text-xs text-rose-600">No valid number</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
