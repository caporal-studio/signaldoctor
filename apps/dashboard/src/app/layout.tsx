import '../styles/tokens.css';
import '../styles/globals.css';
import { AppShell } from '../components/AppShell.js';

export const metadata = { title: 'SignalDoctor' };

const themeScript = `(function(){try{var s=localStorage.getItem('sd-theme');var d=window.matchMedia('(prefers-color-scheme: dark)').matches;var t=(s==='dark'||s==='light')?s:(d?'dark':'light');document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','light');}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
