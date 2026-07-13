export const metadata = { title: 'SignalDoctor' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body style={{ fontFamily: 'system-ui, sans-serif', margin: 0, padding: 24 }}>
        <nav style={{ display: 'flex', gap: 16, marginBottom: 24 }}>
          <strong>SignalDoctor</strong>
          <a href="/incidents">Incidents</a>
          <a href="/events">Events</a>
          <a href="/reconciliation">Reconciliation</a>
          <a href="/discovered">Discovered</a>
          <a href="/field-health">Field Health</a>
          <a href="/volume">Volume</a>
          <a href="/destinations">Destinos</a>
        </nav>
        {children}
      </body>
    </html>
  );
}
