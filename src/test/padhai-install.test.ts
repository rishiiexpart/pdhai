import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync('public/padhai-install.js', 'utf8');
type InstallController = {
  request: () => Promise<string>;
  subscribe: (fn: (installed: boolean) => void) => () => void;
};
function setup(standalone = false) {
  const listeners = new Map<string, (event: unknown) => void>();
  const host: { PadhAIInstall?: InstallController; parent?: unknown; matchMedia: () => { matches: boolean }; navigator: object; addEventListener: (name: string, cb: (event: unknown) => void) => void } = {
    matchMedia: () => ({ matches: standalone }), navigator: {},
    addEventListener: (name, cb) => { listeners.set(name, cb); },
  };
  host.parent = host;
  runInNewContext(source, {
    window: host,
    document: { body: {}, querySelectorAll: () => [], addEventListener: () => {} },
    MutationObserver: class { observe() {} },
  });
  if (!host.PadhAIInstall) throw new Error('Install controller missing');
  return { controller: host.PadhAIInstall, listeners };
}
describe('PadhAI home-screen installation', () => {
  it('uses browser-menu installation when no native prompt is available', async () => {
    expect(await setup().controller.request()).toBe('manual');
  });
  it('uses the captured prompt once and preserves a dismissed choice', async () => {
    const { controller, listeners } = setup();
    const prompt = vi.fn().mockResolvedValue(undefined);
    listeners.get('beforeinstallprompt')?.({ preventDefault: vi.fn(), prompt, userChoice: Promise.resolve({ outcome: 'dismissed' }) });
    expect(await controller.request()).toBe('dismissed');
    expect(await controller.request()).toBe('manual');
    expect(prompt).toHaveBeenCalledTimes(1);
  });
  it('reports completion only after the browser appinstalled event', async () => {
    const { controller, listeners } = setup();
    const states: boolean[] = [];
    controller.subscribe(value => states.push(value));
    listeners.get('appinstalled')?.({});
    expect(states).toEqual([false, true]);
    expect(await controller.request()).toBe('installed');
  });
  it('never prompts an app already launched in standalone mode', async () => {
    expect(await setup(true).controller.request()).toBe('installed');
  });
});