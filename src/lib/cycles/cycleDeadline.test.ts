import { describe, it, expect } from 'vitest';
import { EvaluationCycle, Tenant } from '../db/prisma';
import { getCycleDeadlineUtc, getTenantTimezone } from './cycleDeadline';

function buildCycle(deadlineLocal: string, countryCode: string, customTimezone: string | null = null): EvaluationCycle {
  const tenant: Tenant = {
    id: 't-1',
    name: 'Tenant de prueba',
    countryCode,
    customTimezone,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  return {
    id: 'c-1',
    tenantId: tenant.id,
    title: 'Ciclo de prueba',
    status: 'OPEN',
    deadlineLocal,
    createdAt: new Date(),
    updatedAt: new Date(),
    tenant,
  };
}

describe('cycleDeadline', () => {
  it.each([
    ['MX', '2026-03-03T23:59:00', '2026-03-04T05:59:00.000Z'],
    ['CL', '2026-03-04T23:59:00', '2026-03-05T02:59:00.000Z'],
    ['GB', '2026-02-28T23:59:00', '2026-02-28T23:59:00.000Z'],
    ['CO', '2026-03-05T23:59:00', '2026-03-06T04:59:00.000Z'],
    ['PE', '2026-03-05T23:59:00', '2026-03-06T04:59:00.000Z'],
    ['AR', '2026-03-05T23:59:00', '2026-03-06T02:59:00.000Z'],
    ['ES', '2026-03-05T23:59:00', '2026-03-05T22:59:00.000Z'],
  ])('resolves %s local deadline %s to the real UTC instant', (countryCode, deadlineLocal, expectedUtc) => {
    const deadline = getCycleDeadlineUtc(buildCycle(deadlineLocal, countryCode));
    expect(deadline.toISOString()).toBe(expectedUtc);
  });

  it('follows daylight saving changes instead of a fixed offset', () => {
    expect(getCycleDeadlineUtc(buildCycle('2026-04-15T23:59:00', 'GB')).toISOString()).toBe('2026-04-15T22:59:00.000Z');
    expect(getCycleDeadlineUtc(buildCycle('2026-05-15T23:59:00', 'CL')).toISOString()).toBe('2026-05-16T03:59:00.000Z');
  });

  it('prefers the explicit customTimezone of the tenant over the country default', () => {
    const cycle = buildCycle('2026-03-03T23:59:00', 'MX', 'America/Tijuana');
    expect(getTenantTimezone(cycle.tenant)).toBe('America/Tijuana');
    expect(getCycleDeadlineUtc(cycle).toISOString()).toBe('2026-03-04T07:59:00.000Z');
  });

  it('falls back to the country default when customTimezone is not a valid zone', () => {
    const cycle = buildCycle('2026-03-03T23:59:00', 'MX', 'Zona/Inexistente');
    expect(getTenantTimezone(cycle.tenant)).toBe('America/Mexico_City');
  });

  it('keeps deadlines that already carry an explicit UTC suffix', () => {
    const cycle = buildCycle('2026-03-03T23:59:00Z', 'MX');
    expect(getCycleDeadlineUtc(cycle).toISOString()).toBe('2026-03-03T23:59:00.000Z');
  });
});
