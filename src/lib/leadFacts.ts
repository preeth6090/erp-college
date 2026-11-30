/** Reads "Label: value" lines the website lead arrived with (board, marks, parents' phones, hostel…). */
export function leadFacts(notes: string | null) {
  const facts: Record<string, string> = {};
  for (const line of (notes ?? '').split('\n')) {
    const m = line.match(/^([^:]{2,40}):\s*(.+)$/);
    const key = m?.[1].trim().toLowerCase();
    if (m && key && !(key in facts)) facts[key] = m[2].trim(); // first value wins (a merged lead keeps its original details first)
  }
  const get = (...keys: string[]) => keys.map((k) => facts[k.toLowerCase()]).find(Boolean);
  return {
    father: get("Father's Phone"), mother: get("Mother's Phone"),
    board: get('Board'), tenth: get('10th Marks (%)'), twelfth: get('PUC/12th Marks (%)'), neet: get('NEET Score'),
    stay: get('Day Scholar or Hostel'),
  };
}
