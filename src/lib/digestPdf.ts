import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';

/** Everything the morning report needs. Built by lib/digest.ts from one set of queries. */
export type DigestReport = {
  institution: string;
  day: string; // "Tuesday, 1 December 2026"
  kpis: { label: string; value: number | string; sub?: string; color: string }[];
  byStage: { label: string; value: number; color: string }[];
  bySource: { label: string; value: number }[];
  perDay: { label: string; value: number }[]; // last 14 days
  byCloser: { label: string; value: number }[];
  perBde: { label: string; value: number }[]; // open leads allotted
  today: FollowRow[];
  overdue: FollowRow[];
};
export type FollowRow = { when: string; student: string; phone: string; course: string; stage: string; bde: string; reminder: string };

const hex = (h: string): RGB => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const NAVY = hex('#0f2a5c'), INK = hex('#0f172a'), MUTED = hex('#64748b'), LINE = hex('#e2e8f0'), SOFT = hex('#f8fafc'), BAR = hex('#4f46e5');
const PALETTE = ['#4f46e5', '#0891b2', '#16a34a', '#ea580c', '#db2777', '#7c3aed', '#ca8a04', '#475569'];

/** Standard PDF fonts only know Latin-1 (+ a few extras): swap ₹ and drop anything else they can't draw. */
const safe = (s: string) =>
  s.replace(/₹\s?/g, 'Rs. ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...')
    .replace(/[^\x20-\x7E -ÿ–—•]/g, '');

export async function renderDigestPdf(r: DigestReport): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${r.institution} — lead report ${r.day}`);
  pdf.setAuthor('VidyaOS');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595, H = 842, M = 36;
  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;

  const text = (s: string, x: number, yy: number, size = 9, f: PDFFont = font, color: RGB = INK) => page.drawText(safe(s), { x, y: yy, size, font: f, color });
  const width = (s: string, size: number, f: PDFFont = font) => f.widthOfTextAtSize(safe(s), size);
  const clip = (s: string, max: number, size: number, f: PDFFont = font) => {
    let t = safe(s);
    if (f.widthOfTextAtSize(t, size) <= max) return t;
    while (t.length && f.widthOfTextAtSize(t + '...', size) > max) t = t.slice(0, -1);
    return t + '...';
  };
  const wrap = (s: string, max: number, size: number) => {
    const words = safe(s).split(/\s+/); const lines: string[] = []; let cur = '';
    for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (font.widthOfTextAtSize(t, size) > max && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    return lines;
  };
  const newPage = () => { page = pdf.addPage([W, H]); y = H - M; };
  const need = (h: number) => { if (y - h < M) newPage(); };
  const heading = (s: string, color: RGB = NAVY) => { need(28); y -= 18; text(s, M, y, 12, bold, color); y -= 8; };

  // ── header band
  page.drawRectangle({ x: 0, y: H - 78, width: W, height: 78, color: NAVY });
  text('MORNING LEAD REPORT', M, H - 32, 9, bold, hex('#a5b4fc'));
  text(r.institution, M, H - 52, 18, bold, rgb(1, 1, 1));
  text(r.day, W - M - width(r.day, 10), H - 52, 10, font, hex('#c7d2fe'));
  y = H - 96;

  // ── KPI tiles
  const gap = 8, tw = (W - 2 * M - gap * (r.kpis.length - 1)) / r.kpis.length;
  r.kpis.forEach((k, i) => {
    const x = M + i * (tw + gap);
    page.drawRectangle({ x, y: y - 62, width: tw, height: 62, color: SOFT, borderColor: LINE, borderWidth: 1 });
    page.drawRectangle({ x, y: y - 62, width: 4, height: 62, color: hex(k.color) });
    text(clip(k.label.toUpperCase(), tw - 16, 7, bold), x + 10, y - 15, 7, bold, MUTED);
    text(String(k.value), x + 10, y - 40, 22, bold, hex(k.color));
    if (k.sub) text(clip(k.sub, tw - 16, 7.5), x + 10, y - 54, 7.5, font, MUTED);
  });
  y -= 78;

  // ── charts
  const card = (x: number, top: number, w: number, h: number, title: string) => {
    page.drawRectangle({ x, y: top - h, width: w, height: h, borderColor: LINE, borderWidth: 1, color: rgb(1, 1, 1) });
    text(title, x + 10, top - 16, 9.5, bold, NAVY);
  };
  /** horizontal bars: label | bar | value */
  const hbars = (x: number, top: number, w: number, h: number, title: string, rows: { label: string; value: number; color?: string }[]) => {
    card(x, top, w, h, title);
    const data = rows.filter((d) => d.value > 0).slice(0, 8);
    if (!data.length) { text('No data yet', x + 10, top - 40, 8.5, font, MUTED); return; }
    const max = Math.max(...data.map((d) => d.value)), lw = 78, bw = w - lw - 44, rowH = Math.min(18, (h - 30) / data.length);
    data.forEach((d, i) => {
      const yy = top - 30 - i * rowH;
      text(clip(d.label, lw - 4, 8), x + 10, yy - 9, 8, font, INK);
      const len = Math.max(2, (d.value / max) * bw);
      page.drawRectangle({ x: x + 10 + lw, y: yy - 11, width: bw, height: rowH - 6, color: SOFT });
      page.drawRectangle({ x: x + 10 + lw, y: yy - 11, width: len, height: rowH - 6, color: hex(d.color ?? PALETTE[i % PALETTE.length]) });
      text(String(d.value), x + 14 + lw + len, yy - 9, 8, bold, INK);
    });
  };
  /** columns over time */
  const columns = (x: number, top: number, w: number, h: number, title: string, rows: { label: string; value: number }[]) => {
    card(x, top, w, h, title);
    const base = top - h + 22, ch = h - 52, max = Math.max(1, ...rows.map((d) => d.value)), cw = (w - 24) / rows.length;
    page.drawLine({ start: { x: x + 10, y: base }, end: { x: x + w - 10, y: base }, thickness: 0.7, color: LINE });
    rows.forEach((d, i) => {
      const bh = (d.value / max) * ch, bx = x + 12 + i * cw;
      if (d.value) page.drawRectangle({ x: bx + cw * 0.15, y: base, width: cw * 0.7, height: Math.max(1.5, bh), color: BAR });
      if (d.value) text(String(d.value), bx + cw / 2 - width(String(d.value), 7, bold) / 2, base + bh + 3, 7, bold, INK);
      if (i % 2 === 0 || rows.length <= 8) text(d.label, bx + cw / 2 - width(d.label, 6.5) / 2, base - 10, 6.5, font, MUTED);
    });
  };
  /** stacked 100% bar with a legend — reads like a donut, prints cleanly */
  const share = (x: number, top: number, w: number, h: number, title: string, rows: { label: string; value: number; color: string }[]) => {
    card(x, top, w, h, title);
    const total = rows.reduce((a, b) => a + b.value, 0);
    if (!total) { text('No open leads', x + 10, top - 40, 8.5, font, MUTED); return; }
    let bx = x + 10; const bw = w - 20;
    rows.filter((d) => d.value).forEach((d) => { const seg = (d.value / total) * bw; page.drawRectangle({ x: bx, y: top - 46, width: seg, height: 16, color: hex(d.color) }); bx += seg; });
    rows.forEach((d, i) => {
      const col = i % 2, row = Math.floor(i / 2), lx = x + 10 + col * (bw / 2), ly = top - 66 - row * 14;
      page.drawRectangle({ x: lx, y: ly - 1, width: 8, height: 8, color: hex(d.color) });
      text(`${d.label}  ${d.value} (${Math.round((d.value / total) * 100)}%)`, lx + 12, ly, 8, font, INK);
    });
  };

  const cw2 = (W - 2 * M - 10) / 2;
  need(150);
  share(M, y, cw2, 140, 'Open leads by stage', r.byStage);
  hbars(M + cw2 + 10, y, cw2, 140, 'All leads by source', r.bySource);
  y -= 150;
  need(150);
  columns(M, y, W - 2 * M, 140, 'Leads received per day (last 14 days)', r.perDay);
  y -= 150;
  need(150);
  hbars(M, y, cw2, 140, 'Admissions closed by', r.byCloser);
  hbars(M + cw2 + 10, y, cw2, 140, 'Open leads allotted per BDE', r.perBde);
  y -= 150;

  // ── follow-up tables with the reminder to forward
  const cols = [{ t: 'When', w: 58 }, { t: 'Student / phone', w: 118 }, { t: 'Course · stage', w: 96 }, { t: 'Tell (BDE)', w: 70 }, { t: 'Reminder to send', w: W - 2 * M - 342 }];
  const table = (title: string, rows: FollowRow[], accent: string) => {
    heading(`${title} (${rows.length})`, hex(accent));
    if (!rows.length) { text('None.', M, y - 6, 9, font, MUTED); y -= 16; return; }
    const head = () => {
      page.drawRectangle({ x: M, y: y - 16, width: W - 2 * M, height: 16, color: hex('#eef2ff') });
      let x = M + 4; cols.forEach((c) => { text(c.t, x, y - 11, 7.5, bold, NAVY); x += c.w; });
      y -= 18;
    };
    head();
    rows.forEach((r2, i) => {
      const rem = wrap(r2.reminder, cols[4].w - 8, 7.5).slice(0, 4);
      const rh = Math.max(36, 10 + rem.length * 9.5);
      if (y - rh < M) { newPage(); head(); }
      if (i % 2) page.drawRectangle({ x: M, y: y - rh, width: W - 2 * M, height: rh, color: SOFT });
      let x = M + 4;
      const [d1, ...d2] = r2.when.split(', '); // "Tue 1 Dec" / "10:30 am"
      text(clip(d2.join(', ') || d1, cols[0].w - 6, 9, bold), x, y - 11, 9, bold, hex(accent));
      if (d2.length) text(clip(d1, cols[0].w - 6, 7.5), x, y - 21, 7.5, font, MUTED);
      x += cols[0].w;
      text(clip(r2.student, cols[1].w - 6, 8.5, bold), x, y - 11, 8.5, bold); text(clip(r2.phone, cols[1].w - 6, 8), x, y - 21, 8, font, MUTED); x += cols[1].w;
      const course = wrap(r2.course, cols[2].w - 6, 8).slice(0, 2);
      course.forEach((l, j) => text(l, x, y - 11 - j * 9, 8));
      text(clip(r2.stage, cols[2].w - 6, 8, bold), x, y - 13 - course.length * 9, 8, bold, MUTED); x += cols[2].w;
      text(clip(r2.bde, cols[3].w - 6, 8.5, bold), x, y - 11, 8.5, bold); x += cols[3].w;
      rem.forEach((l, j) => text(l, x, y - 10 - j * 9.5, 7.5, font, INK));
      page.drawLine({ start: { x: M, y: y - rh }, end: { x: W - M, y: y - rh }, thickness: 0.5, color: LINE });
      y -= rh;
    });
  };
  table("Today's follow-ups", r.today, '#b45309');
  table('Overdue follow-ups', r.overdue, '#be123c');

  // ── footer on every page
  pdf.getPages().forEach((p, i, all) => {
    p.drawText(safe(`VidyaOS · ${r.institution} · page ${i + 1} of ${all.length}`), { x: M, y: 18, size: 7, font, color: MUTED });
  });
  return pdf.save();
}
