const word = (w: string) => {
  if (/^and$/i.test(w)) return 'and';
  if (/^[a-z]$/i.test(w)) return w.toUpperCase();
  if (/^[A-Z]{2}$/.test(w) && !/[AEIOU]/.test(w)) return w; // initials run together, e.g. HP
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
};

/** "TEJAS N" → "Tejas N", "R.Kaushik" → "R. Kaushik", "Sunidhi H.N" unchanged. */
export function nameCase(raw: string) {
  return raw.trim().replace(/\s*\.\s*/g, '.').replace(/\s+/g, ' ').split(' ').map((t) => {
    if (/^([a-z]\.)+[a-z]?\.?$/i.test(t)) return t.toUpperCase();
    const parts = t.split('.').filter(Boolean);
    return parts.map((p, i) => word(p) + (p.length === 1 && i < parts.length - 1 ? '.' : '')).join(' ');
  }).join(' ');
}
