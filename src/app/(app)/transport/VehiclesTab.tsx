import Link from 'next/link';
import { db } from '@/lib/db';
import { Card } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { countdown, expiryStatus, type ExpiryField } from '@/lib/vehicleDocs';

const COLS: { label: string; field: ExpiryField; doc: string }[] = [
  { label: 'RC', field: 'rc_expiry', doc: 'RC' },
  { label: 'Insurance', field: 'insurance_expiry', doc: 'Insurance' },
  { label: 'PUC', field: 'puc_expiry', doc: 'PUC' },
  { label: 'FC', field: 'fitness_expiry', doc: 'FC' },
  { label: 'Road Tax', field: 'road_tax_expiry', doc: 'Road Tax' },
];
const tone = { Valid: 'text-emerald-600', Expiring: 'text-amber-600', Expired: 'text-rose-600', 'No expiry': 'text-slate-400' } as const;

/** One cell: "5m 25d left" over the date, coloured by how close it is; a link to the scanned copy when there is one. */
function Due({ date, file }: { date: Date | null; file?: string | null }) {
  if (!date) return file ? <a href={file} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-indigo-600 hover:underline">View</a> : <span className="text-sm text-slate-300">NA</span>;
  const s = expiryStatus(date);
  return (
    <div className="leading-tight">
      {s === 'Valid'
        ? <div className={`text-sm font-semibold ${tone[s]}`}>{fmtDate(date)}</div>
        : <><div className={`text-sm font-semibold ${tone[s]}`}>{countdown(date)}</div><div className="text-[11px] text-slate-400">{fmtDate(date)}</div></>}
      {file && <a href={file} target="_blank" rel="noopener noreferrer" className="text-[11px] font-medium text-indigo-600 hover:underline">View</a>}
    </div>
  );
}

export async function VehiclesTab() {
  const vehicles = await db.transportVehicle.findMany({
    include: {
      transportRoutes: { select: { route_name: true } },
      services: { orderBy: { service_date: 'desc' }, take: 1 },
      documents: { where: { file_url: { not: null } }, orderBy: { created_at: 'desc' }, select: { doc_type: true, file_url: true } },
    },
    orderBy: { registration_no: 'asc' },
  });
  if (!vehicles.length) return <Card><p className="text-sm text-slate-500">No vehicles yet — add one on the Overview tab.</p></Card>;
  const due = vehicles.flatMap((v) => COLS.map((c) => expiryStatus(v[c.field]))).filter((s) => s === 'Expired' || s === 'Expiring').length; // yellow within 15 days, red once expired
  return (
    <div className="space-y-3">
      {due > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900"><b>{due}</b> certificate{due === 1 ? '' : 's'} expired or expiring within 15 days. Upload the renewed copy on the <Link href="?tab=documents" className="font-semibold underline">Documents</Link> tab.</div>}
      <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)]">
        <table className="w-full min-w-[900px] text-left">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Vehicle</th><th className="px-3 py-3">Last service</th><th className="px-3 py-3">Next service</th>
              {COLS.map((c) => <th key={c.field} className="px-3 py-3">{c.label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {vehicles.map((v) => {
              const last = v.services[0];
              const fileOf = (doc: string) => v.documents.find((d) => d.doc_type === doc)?.file_url;
              return (
                <tr key={v.id} className="align-top">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{v.registration_no}</div>
                    <div className="text-xs text-slate-500">{v.vehicle_type}{v.driver_name !== '—' ? ` · Driver: ${v.driver_name}` : ''}</div>
                    {v.transportRoutes.length > 0 && <div className="text-xs text-slate-500">Route: {v.transportRoutes.map((r) => r.route_name).join(', ')}</div>}
                  </td>
                  <td className="px-3 py-3">{last ? <div className="leading-tight"><div className="text-sm font-medium text-slate-700">{fmtDate(last.service_date)}</div><div className="text-[11px] text-slate-400">{last.service_type}{last.odometer_km ? ` · ${last.odometer_km.toLocaleString('en-IN')} km` : ''}</div></div> : <span className="text-sm text-slate-300">—</span>}</td>
                  <td className="px-3 py-3"><Due date={last?.next_due_date ?? null} /></td>
                  {COLS.map((c) => <td key={c.field} className="px-3 py-3"><Due date={v[c.field]} file={fileOf(c.doc)} /></td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-400">Green: valid · Yellow: expires within 15 days · Red: expired. Dates come from the newest document of each type, or from the vehicle&apos;s own details.</p>
    </div>
  );
}
