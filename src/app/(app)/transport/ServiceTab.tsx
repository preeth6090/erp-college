import { db } from '@/lib/db';
import { ActionForm, SubmitButton } from '@/components/forms';
import { Card, FormGrid, Input, Select, inputCls } from '@/components/ui';
import { deleteService, logService } from '@/actions/transport';
import { fmtDate } from '@/lib/format';
import { SERVICE_TYPES, countdown, expiryStatus, expiryTone } from '@/lib/vehicleDocs';

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export async function ServiceTab({ vehicle }: { vehicle?: string }) {
  const yearStart = new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date())}-01-01T00:00:00+05:30`);
  const [vehicles, services, spend] = await Promise.all([
    db.transportVehicle.findMany({ select: { id: true, registration_no: true }, orderBy: { registration_no: 'asc' } }),
    db.vehicleService.findMany({ where: vehicle ? { vehicle_id: Number(vehicle) || -1 } : {}, include: { vehicle: { select: { registration_no: true } } }, orderBy: { service_date: 'desc' }, take: 300 }),
    db.vehicleService.groupBy({ by: ['vehicle_id'], where: { service_date: { gte: yearStart } }, _sum: { cost: true }, _count: { _all: true } }),
  ]);
  const name = new Map(vehicles.map((v) => [v.id, v.registration_no]));
  const total = spend.reduce((a, s) => a + (s._sum.cost ?? 0), 0);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-indigo-700">Spent on servicing this year</div>
          <div className="mt-1 text-2xl font-extrabold text-indigo-800">{inr(total)}</div>
          <div className="text-xs text-indigo-700">{spend.reduce((a, s) => a + s._count._all, 0)} visits</div>
        </div>
        {spend.sort((a, b) => (b._sum.cost ?? 0) - (a._sum.cost ?? 0)).slice(0, 3).map((s) => (
          <div key={s.vehicle_id} className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{name.get(s.vehicle_id)}</div>
            <div className="mt-1 text-xl font-bold text-slate-800">{inr(s._sum.cost ?? 0)}</div>
            <div className="text-xs text-slate-500">{s._count._all} visit{s._count._all === 1 ? '' : 's'} this year</div>
          </div>
        ))}
      </div>

      <Card title="Log a service">
        <ActionForm action={logService}>
          <FormGrid cols={4}>
            <Select label="Vehicle *" name="vehicle_id" required placeholder="Choose vehicle" options={vehicles.map((v) => ({ value: v.id, label: v.registration_no }))} />
            <Input label="Service date *" name="service_date" type="date" required />
            <Select label="Type" name="service_type" options={[...SERVICE_TYPES]} />
            <Input label="Odometer (km)" name="odometer_km" type="number" min={0} />
            <Input label="Garage / workshop" name="garage" />
            <Input label="Cost (₹)" name="cost" type="number" min={0} step="1" />
            <Input label="Next service due" name="next_due_date" type="date" />
            <label className="block text-xs font-medium text-slate-700">Bill (PDF or photo)
              <input type="file" name="bill" accept="application/pdf,image/*" className={inputCls + ' mt-1 py-1.5 text-xs'} />
            </label>
          </FormGrid>
          <Input label="What was done" name="description" placeholder="e.g. Engine oil + filter, front brake pads replaced" />
          <SubmitButton>Save service</SubmitButton>
        </ActionForm>
      </Card>

      <Card title={`Service history (${services.length})`} actions={
        <form method="GET" className="flex gap-2">
          <input type="hidden" name="tab" value="service" />
          <select name="vehicle" defaultValue={vehicle ?? ''} className={inputCls + ' w-auto py-1 text-xs'}><option value="">All vehicles</option>{vehicles.map((v) => <option key={v.id} value={v.id}>{v.registration_no}</option>)}</select>
          <button className="rounded-lg bg-slate-800 px-3 text-xs font-semibold text-white">Show</button>
        </form>
      }>
        {services.length === 0 ? <p className="p-4 text-sm text-slate-500">No services logged yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr className="border-b border-slate-100"><th className="px-4 py-2.5">Date</th><th className="px-3 py-2.5">Vehicle</th><th className="px-3 py-2.5">Type</th><th className="px-3 py-2.5">Work done</th><th className="px-3 py-2.5">Km</th><th className="px-3 py-2.5">Garage</th><th className="px-3 py-2.5 text-right">Cost</th><th className="px-3 py-2.5">Next due</th><th className="px-3 py-2.5">Bill</th><th className="px-3 py-2.5" /></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {services.map((s) => (
                  <tr key={s.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-800">{fmtDate(s.service_date)}</td>
                    <td className="px-3 py-2.5 text-slate-700">{s.vehicle.registration_no}</td>
                    <td className="px-3 py-2.5"><span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{s.service_type}</span></td>
                    <td className="max-w-[18rem] px-3 py-2.5 text-xs text-slate-600">{s.description ?? '—'}</td>
                    <td className="px-3 py-2.5 text-xs tabular-nums text-slate-600">{s.odometer_km?.toLocaleString('en-IN') ?? '—'}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">{s.garage ?? '—'}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-800">{s.cost != null ? inr(s.cost) : '—'}</td>
                    <td className="px-3 py-2.5">{s.next_due_date ? <span className={`rounded-md border px-2 py-0.5 text-xs font-medium ${expiryTone[expiryStatus(s.next_due_date)]}`}>{expiryStatus(s.next_due_date) === 'Valid' ? fmtDate(s.next_due_date) : countdown(s.next_due_date).replace('Expired', 'Overdue').replace('Expires today', 'Due today')}</span> : <span className="text-xs text-slate-300">—</span>}</td>
                    <td className="px-3 py-2.5">{s.bill_url ? <a href={s.bill_url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-indigo-600 hover:underline">View</a> : <span className="text-xs text-slate-300">—</span>}</td>
                    <td className="px-3 py-2.5"><ActionForm action={deleteService} hidden={{ id: s.id }} reset={false} inline><button title="Delete entry" className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600">✕</button></ActionForm></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
