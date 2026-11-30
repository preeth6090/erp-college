'use server';

import { updateTag } from 'next/cache';
import { z } from 'zod';
import { db } from '@/lib/db';
import { run, audit, UserError, type ActionState } from '@/lib/action';
import { parse, str, optStr, optDate, date, oneOf, int, optInt, num } from '@/lib/validators';
import { saveUpload } from '@/lib/upload';
import { DOC_KEYS, DOC_TYPES, SERVICE_TYPES, docLabel } from '@/lib/vehicleDocs';

const G = { module: 'transport' } as const;
const blank = (v: unknown) => (v === '' || v === null ? undefined : v);
/** Live-tracking links must be real web links — never javascript: or similar. */
const link = () => z.preprocess(blank, z.string().trim().max(1000).url('must be a full link starting with https://').refine((u) => /^https?:\/\//i.test(u), 'must start with http:// or https://').optional());

const vehicleShape = {
  registration_no: str(40), vehicle_type: oneOf(['Bus', 'Mini Bus', 'Van'] as const), capacity: int(1, 200),
  driver_name: optStr(100), driver_phone: optStr(20), driver_license: optStr(40), gps_device_id: optStr(60),
  tracking_url: link(), insurance_expiry: optDate(), fitness_expiry: optDate(), rc_expiry: optDate(), puc_expiry: optDate(), road_tax_expiry: optDate(),
};

export async function addVehicle(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (actor) => {
    const d = parse(z.object(vehicleShape), fd);
    const reg = d.registration_no.replace(/\s+/g, ' ');
    await db.transportVehicle.create({ data: { ...d, registration_no: reg, driver_name: d.driver_name ?? '—', driver_phone: d.driver_phone ?? '—' } });
    await audit(actor, 'VEHICLE_ADDED', 'Transport', `Added vehicle ${reg}`);
    return `Vehicle ${reg} added${d.tracking_url ? ' with its live-tracking link' : ' — add its OneLap tracking link so staff and parents can see where it is'}.`;
  });
}

export async function updateVehicle(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (actor) => {
    const d = parse(z.object({ id: int(1), ...vehicleShape }), fd);
    const { id, ...rest } = d;
    const reg = rest.registration_no.replace(/\s+/g, ' ');
    await db.transportVehicle.update({ where: { id }, data: { ...rest, registration_no: reg, driver_name: rest.driver_name ?? '—', driver_phone: rest.driver_phone ?? '—', tracking_url: rest.tracking_url ?? null, driver_license: rest.driver_license ?? null, gps_device_id: rest.gps_device_id ?? null, insurance_expiry: rest.insurance_expiry ?? null, fitness_expiry: rest.fitness_expiry ?? null } });
    await audit(actor, 'VEHICLE_UPDATED', 'Transport', `Updated vehicle ${reg}`);
    return `Vehicle ${reg} updated.`;
  });
}

export async function deleteVehicle(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (actor) => {
    const d = parse(z.object({ id: int(1) }), fd);
    const v = await db.transportVehicle.findUniqueOrThrow({ where: { id: d.id }, include: { _count: { select: { transportRoutes: true } } } });
    if (v._count.transportRoutes > 0) throw new UserError('Move this vehicle’s routes to another vehicle first.');
    await db.transportVehicle.delete({ where: { id: d.id } });
    await audit(actor, 'VEHICLE_REMOVED', 'Transport', `Removed vehicle ${v.registration_no}`);
    return `Vehicle ${v.registration_no} removed.`;
  });
}

const stops = () => z.preprocess(blank, z.string().max(4000).optional());
const toStops = (t?: string) => JSON.stringify([...new Set((t ?? '').split(/[\n,;→>]+/).map((x) => x.trim()).filter(Boolean))].slice(0, 60));

export async function addRoute(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async () => {
    const d = parse(z.object({ route_name: str(120), transport_vehicle_id: optInt(1), stops: stops(), monthly_fee: num(0) }), fd);
    await db.transportRoute.create({ data: { route_name: d.route_name, transport_vehicle_id: d.transport_vehicle_id, stops_json: toStops(d.stops), monthly_fee: d.monthly_fee } });
    return `Route “${d.route_name}” added.`;
  });
}

export async function updateRoute(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async () => {
    const d = parse(z.object({ id: int(1), route_name: str(120), transport_vehicle_id: optInt(1), stops: stops(), monthly_fee: num(0) }), fd);
    await db.transportRoute.update({ where: { id: d.id }, data: { route_name: d.route_name, transport_vehicle_id: d.transport_vehicle_id ?? null, stops_json: toStops(d.stops), monthly_fee: d.monthly_fee } });
    return 'Route updated.';
  });
}

export async function cancelAllocation(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async () => {
    const d = parse(z.object({ id: int(1) }), fd);
    await db.transportAllocation.update({ where: { id: d.id }, data: { status: 'Cancelled' } });
    return 'Transport cancelled for this student.';
  });
}

/** Optional link to the OneLap fleet dashboard (all vehicles on one map). */
export async function saveFleetLink(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (actor) => {
    const d = parse(z.object({ fleet_url: link() }), fd);
    await db.systemSetting.upsert({ where: { key: 'transport.fleet_url' }, update: { value: d.fleet_url ?? '' }, create: { key: 'transport.fleet_url', group_name: 'transport', value: d.fleet_url ?? '' } });
    updateTag('transport');
    await audit(actor, 'FLEET_LINK_SAVED', 'Transport', 'Updated OneLap fleet link');
    return d.fleet_url ? 'Fleet map link saved.' : 'Fleet map link removed.';
  });
}

// ── Vehicle documents & service history ───────────────────────────────────────

/** Keeps the vehicle's expiry column for a document type equal to its newest document of that type. */
async function syncExpiry(vehicleId: number, docType: string) {
  const field = DOC_TYPES.find((d) => d.key === docType)?.field;
  if (!field) return;
  const latest = await db.vehicleDocument.findFirst({ where: { vehicle_id: vehicleId, doc_type: docType, expiry: { not: null } }, orderBy: { expiry: 'desc' }, select: { expiry: true } });
  await db.transportVehicle.update({ where: { id: vehicleId }, data: { [field]: latest?.expiry ?? null } });
}

export async function uploadVehicleDocument(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (actor) => {
    const d = parse(z.object({ vehicle_id: int(1), doc_type: z.enum(DOC_KEYS), doc_number: optStr(80), expiry: optDate(), notes: optStr(500) }), fd);
    let file_url: string | null = null;
    try { file_url = await saveUpload(fd.get('file'), 'vehicle-docs', 4 * 1024 * 1024); } catch (e) { throw new UserError((e as Error).message); }
    const v = await db.transportVehicle.findUniqueOrThrow({ where: { id: d.vehicle_id }, select: { registration_no: true } });
    await db.vehicleDocument.create({ data: { ...d, file_url, created_by_id: actor.id } });
    await syncExpiry(d.vehicle_id, d.doc_type);
    await audit(actor, 'VEHICLE_DOC_ADDED', 'Transport', `${d.doc_type} for ${v.registration_no}`);
    return `${docLabel(d.doc_type)} saved for ${v.registration_no}.`;
  });
}

export async function setDocumentVerified(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (actor) => {
    const d = parse(z.object({ id: int(1), verified: z.enum(['1', '0']) }), fd);
    const on = d.verified === '1';
    await db.vehicleDocument.update({ where: { id: d.id }, data: { verified: on, verified_by_id: on ? actor.id : null, verified_at: on ? new Date() : null } });
    return on ? 'Marked as verified.' : 'Verification removed.';
  });
}

export async function deleteVehicleDocument(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (actor) => {
    const { id } = parse(z.object({ id: int(1) }), fd);
    const doc = await db.vehicleDocument.delete({ where: { id } });
    await syncExpiry(doc.vehicle_id, doc.doc_type);
    await audit(actor, 'VEHICLE_DOC_REMOVED', 'Transport', `Removed ${doc.doc_type} ${doc.doc_number ?? ''}`);
    return 'Document removed.';
  });
}

export async function logService(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async (actor) => {
    const d = parse(z.object({
      vehicle_id: int(1), service_date: date(), service_type: z.enum(SERVICE_TYPES), odometer_km: optInt(0, 5_000_000),
      garage: optStr(120), cost: z.preprocess(blank, num(0).optional()), description: optStr(2000), next_due_date: optDate(),
    }), fd);
    let bill_url: string | null = null;
    try { bill_url = await saveUpload(fd.get('bill'), 'vehicle-bills', 4 * 1024 * 1024); } catch (e) { throw new UserError((e as Error).message); }
    const v = await db.transportVehicle.findUniqueOrThrow({ where: { id: d.vehicle_id }, select: { registration_no: true } });
    await db.vehicleService.create({ data: { ...d, bill_url, created_by_id: actor.id } });
    await audit(actor, 'VEHICLE_SERVICED', 'Transport', `${d.service_type} for ${v.registration_no}`);
    return `Service logged for ${v.registration_no}.`;
  });
}

export async function deleteService(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(G, async () => {
    const { id } = parse(z.object({ id: int(1) }), fd);
    await db.vehicleService.delete({ where: { id } });
    return 'Service entry removed.';
  });
}
