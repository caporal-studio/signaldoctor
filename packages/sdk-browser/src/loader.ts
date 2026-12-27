import { SignalDoctor } from './index.js';

// The one-line install, like Google Analytics: the page defines a tiny queue function and loads
// this file asynchronously. Calls made before the file arrives are replayed in order; after that
// `signaldoctor(...)` calls the SDK directly. Nothing here may throw into the host page.
//
//   <script>window.signaldoctor=window.signaldoctor||function(){(signaldoctor.q=signaldoctor.q||[]).push(arguments)};
//   signaldoctor('init',{token:'<public token>',endpoint:'https://<host>/events'});</script>
//   <script async src="https://<host>/sdk.js"></script>
//
// Then, on the order confirmation page (or a GTM tag):
//   signaldoctor('track','purchase_completed',{order_id:'123',value:249.9,currency:'BRL'});

type Call = [string, ...unknown[]];
type Queue = ((...args: unknown[]) => void) & { q?: ArrayLike<unknown>[]; loaded?: boolean };

export function dispatch(call: Call): void {
  const [method, ...args] = call;
  try {
    if (method === 'init') SignalDoctor.init(args[0] as Parameters<typeof SignalDoctor.init>[0]);
    else if (method === 'track') void SignalDoctor.track(args[0] as string, (args[1] ?? {}) as Record<string, unknown>).catch(() => {});
  } catch {
    // an SDK problem must never break the store's page
  }
}

export function boot(win: { signaldoctor?: Queue }): void {
  const existing = win.signaldoctor;
  if (existing?.loaded) return;
  const pending = existing?.q ? Array.from(existing.q, (a) => Array.from(a) as Call) : [];
  const fn: Queue = (...args: unknown[]) => dispatch(args as Call);
  fn.loaded = true;
  win.signaldoctor = fn;
  // init first, whatever order the page queued things in, so early track() calls are not lost
  pending.sort((a, b) => (a[0] === 'init' ? -1 : 0) - (b[0] === 'init' ? -1 : 0));
  for (const call of pending) dispatch(call);
}

if (typeof window !== 'undefined') boot(window as unknown as { signaldoctor?: Queue });
