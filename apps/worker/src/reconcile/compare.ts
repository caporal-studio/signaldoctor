import type { CompareField } from '@signaldoctor/tracking-plan';

export function compareField(
  spec: CompareField,
  backendVal: unknown,
  browserVal: unknown,
): { equal: boolean; backend: unknown; browser: unknown } {
  let equal: boolean;
  switch (spec.mode) {
    case 'numeric': {
      const tol = spec.tolerance ?? 0;
      equal = Math.abs(Number(backendVal) - Number(browserVal)) <= tol;
      break;
    }
    case 'normalized': {
      const norm = (v: unknown) => String(v).trim().toLowerCase();
      equal = norm(backendVal) === norm(browserVal);
      break;
    }
    case 'exact':
    default:
      equal = String(backendVal) === String(browserVal);
      break;
  }
  return { equal, backend: backendVal, browser: browserVal };
}

export function compareFields(
  specs: CompareField[],
  backend: Record<string, unknown>,
  browser: Record<string, unknown>,
): { field: string; backend: unknown; browser: unknown }[] {
  const diffs: { field: string; backend: unknown; browser: unknown }[] = [];
  for (const spec of specs) {
    const r = compareField(spec, backend[spec.field], browser[spec.field]);
    if (!r.equal) diffs.push({ field: spec.field, backend: r.backend, browser: r.browser });
  }
  return diffs;
}
