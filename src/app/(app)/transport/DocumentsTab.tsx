import { db } from '@/lib/db';
import { ActionForm, SubmitButton } from '@/components/forms';
import { Card, FormGrid, Input, Select, inputCls } from '@/components/ui';
import { deleteVehicleDocument, setDocumentVerified, uploadVehicleDocument } from '@/actions/transport';
import { fmtDate } from '@/lib/format';
import { DOC_TYPES, countdown, docLabel, expiryStatus, expiryTone, type ExpiryStatus } from '@/lib/vehicleDocs';

export async function DocumentsTab({ type, status, vehicle }: { type?: string; status?: string; vehicle?: string }) {
  const [vehicles, docs] = await Promise.all([
    db.transportVehicle.findMany({ select: { id: true, registration_no: true }, orderBy: { registration_no: 'asc' } }),
    db.vehicleDocument.findMany({
      where: { ...(type ? { doc_type: type } : {}), ...(vehicle ? { vehicle_id: Number(vehicle) || -1 } : {}) },
      include: { vehicle: { select: { registration_no: true } } },
      orderBy: [{ expiry: { sort: 'asc', nulls: 'last' } }, { created_at: 'desc' }],
    }),
  ]);
  const shown = status ? docs.filter((d) => expiryStatus(d.expiry) === status) : docs;
  return (
    <div className="space-y-4">
      <Card title="Upload a document">
        <ActionForm action={uploadVehicleDocument}>
          <FormGrid cols={3}>
            <Select label="Vehicle *" name="vehicle_id" required placeholder="Choose vehicle" options={vehicles.map((v) => ({ value: v.id, label: v.registration_no }))} />
            <Select label="Document type *" name="doc_type" required options={DOC_TYPES.map((d) => ({ value: d.key, label: d.label }))} />
            <Input label="Document number" name="doc_number" placeholder="e.g. policy / receipt no." />
            <Input label="Valid until" name="expiry" type="date" />
            <label className="block text-xs font-medium text-slate-700">Scanned copy (PDF or photo, max 4 MB)
              <input type="file" name="file" accept="application/pdf,image/*" className={inputCls + ' mt-1 py-1.5 text-xs'} />
            </label>
            <Input label="Notes" name="notes" />
          </FormGrid>
          <SubmitButton>Save document</SubmitButton>
        </ActionForm>
      </Card>

      <Card title={`Documents (${shown.length})`}>
        <form method="GET" className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          <input type="hidden" name="tab" value="documents" />
          <select name="vehicle" defaultValue={vehicle ?? ''} aria-label="Vehicle" className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs"><option value="">All vehicles</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.registration_no}</option>)}</select>
          <select name="type" defaultValue={type ?? ''} aria-label="Document type" className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs"><option value="">All types</option>{DOC_TYPES.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}</select>
          <select name="status" defaultValue={status ?? ''} aria-label="Status" className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs"><option value="">Any status</option>{(['Valid', 'Expiring', 'Expired', 'No expiry'] as ExpiryStatus[]).map((s) => <option key={s}>{s}</option>)}</select>
          <button className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white">Filter</button>
        </form>
        {shown.length === 0 ? <p className="p-4 text-sm text-slate-500">No documents yet. Upload the RC, insurance, PUC, fitness and road-tax papers for each vehicle above.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr className="border-b border-slate-100"><th className="px-4 py-2.5">Vehicle</th><th className="px-3 py-2.5">Type</th><th className="px-3 py-2.5">Document #</th><th className="px-3 py-2.5">Expiry</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5">Verification</th><th className="px-3 py-2.5">File</th><th className="px-3 py-2.5" /></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((d) => {
                  const s = expiryStatus(d.expiry);
                  return (
                    <tr key={d.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{d.vehicle.registration_no}</td>
                      <td className="px-3 py-2.5 text-slate-700">{docLabel(d.doc_type)}</td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-600">{d.doc_number ?? '—'}</td>
                      <td className="px-3 py-2.5">{d.expiry ? <span className={`rounded-md border px-2 py-0.5 text-xs font-medium ${expiryTone[s]}`}>{fmtDate(d.expiry)}</span> : <span className="text-slate-300">—</span>}</td>
                      <td className="px-3 py-2.5">{d.expiry ? <span className={`rounded-md border px-2 py-0.5 text-xs font-medium ${expiryTone[s]}`}>{s === 'Valid' ? 'Valid' : countdown(d.expiry).replace(' left', '').replace(/^(\d)/, 'Expires in $1')}</span> : <span className="text-xs text-slate-400">No expiry</span>}</td>
                      <td className="px-3 py-2.5">
                        <ActionForm action={setDocumentVerified} hidden={{ id: d.id, verified: d.verified ? '0' : '1' }} reset={false} inline>
                          <button title={d.verified ? 'Click to remove verification' : 'Checked the original? Click to mark verified'} className={`rounded-md border px-2 py-0.5 text-xs font-medium ${d.verified ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-300 hover:text-indigo-700'}`}>
                            {d.verified ? '✓ Verified' : 'Not verified'}
                          </button>
                        </ActionForm>
                      </td>
                      <td className="px-3 py-2.5">{d.file_url ? <a href={d.file_url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-indigo-600 hover:underline">View</a> : <span className="text-xs text-slate-300">—</span>}</td>
                      <td className="px-3 py-2.5">
                        <ActionForm action={deleteVehicleDocument} hidden={{ id: d.id }} reset={false} inline>
                          <button title="Delete document" className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600">✕</button>
                        </ActionForm>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
