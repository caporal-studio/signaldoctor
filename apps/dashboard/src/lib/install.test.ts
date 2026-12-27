import { describe, it, expect, afterEach } from 'vitest';
import { headSnippet, purchaseSnippet, collectorUrl } from './install.js';

const ORIG = { ...process.env };
afterEach(() => { process.env = { ...ORIG }; });

describe('install snippets', () => {
  it('builds the head snippet with the token and the collector URL, quoted safely', () => {
    const s = headSnippet('https://track.example.com', 'abc_123-XYZ');
    expect(s).toContain(`signaldoctor('init',{token:"abc_123-XYZ",endpoint:"https://track.example.com/events"});`);
    expect(s).toContain('<script async src="https://track.example.com/sdk.js"></script>');
  });
  it('quotes an event name that contains quotes instead of breaking out of the string', () => {
    expect(purchaseSnippet(`x');alert(1);//`)).toContain(`signaldoctor('track',"x');alert(1);//",{`);
  });
  it('accepts only a plain origin as COLLECTOR_PUBLIC_URL', () => {
    process.env.COLLECTOR_PUBLIC_URL = 'https://track.example.com/';
    expect(collectorUrl()).toBe('https://track.example.com');
    process.env.COLLECTOR_PUBLIC_URL = 'https://track.example.com/x"><script>';
    expect(collectorUrl()).toBeNull();
    delete process.env.COLLECTOR_PUBLIC_URL;
    expect(collectorUrl()).toBeNull();
  });
});
