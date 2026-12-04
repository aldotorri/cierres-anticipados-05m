import { EvaluationCycle, Tenant } from '../db/prisma';
import { getCountryDefaultTimezone } from '../tenants/countryConfig';

function isValidTimezone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

// Zona del cliente: primero la zona explicita de la subcuenta, luego el mapa por pais.
export function getTenantTimezone(tenant?: Tenant | null): string {
  if (tenant?.customTimezone && isValidTimezone(tenant.customTimezone)) {
    return tenant.customTimezone;
  }
  return getCountryDefaultTimezone(tenant?.countryCode ?? '');
}

// Diferencia en ms entre la hora local de la zona y UTC en un instante dado.
function getTimezoneOffsetMs(instantMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instantMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const localAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return localAsUtc - Math.floor(instantMs / 1000) * 1000;
}

// Convierte una fecha local sin zona ("2026-03-03T23:59:00") al instante UTC real en esa zona.
export function localDateTimeToUtc(localDateTime: string, timeZone: string): Date {
  const wallClockMs = new Date(`${localDateTime}Z`).getTime();
  const firstGuess = wallClockMs - getTimezoneOffsetMs(wallClockMs, timeZone);
  return new Date(wallClockMs - getTimezoneOffsetMs(firstGuess, timeZone));
}

// Unico punto donde se calcula el vencimiento real de un ciclo.
export function getCycleDeadlineUtc(cycle: EvaluationCycle): Date {
  if (cycle.deadlineLocal.endsWith('Z')) {
    return new Date(cycle.deadlineLocal);
  }
  return localDateTimeToUtc(cycle.deadlineLocal, getTenantTimezone(cycle.tenant));
}
