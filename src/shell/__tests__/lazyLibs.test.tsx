import { render, screen } from '@testing-library/react';
import { lazy } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import LazyView from '../LazyView';
import { loadOnce, PartLoadError } from '../lazyLibs';

afterEach(() => vi.restoreAllMocks());

describe('loadOnce', () => {
  test('loads once however many ask', async () => {
    const load = vi.fn(async () => ({ n: 1 }));
    const get = loadOnce(load, 'the thing');
    const [a, b] = await Promise.all([get(), get()]);
    expect(a).toBe(b);
    expect(load).toHaveBeenCalledTimes(1);
  });

  test('a failure is a sentence, and the next try really tries again', async () => {
    const load = vi.fn<() => Promise<number>>().mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module')).mockResolvedValueOnce(7);
    const get = loadOnce(load, 'the PDF tools');
    await expect(get()).rejects.toThrow("Couldn't load the PDF tools. Check your connection, then reload the page.");
    await expect(get()).resolves.toBe(7);
  });
});

describe('LazyView', () => {
  test('says what is loading, then shows it', async () => {
    const View = lazy(loadOnce(async () => ({ default: () => <p>the tab</p> }), 'the tab view'));
    render(<LazyView what="the tab view"><View /></LazyView>);
    expect(screen.getByRole('status').textContent).toBe('Loading the tab view…');
    expect(await screen.findByText('the tab')).toBeTruthy();
  });

  test('a view that cannot be loaded leaves the rest of the page standing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const View = lazy(loadOnce<{ default: () => JSX.Element }>(async () => { throw new Error('offline'); }, 'Write'));
    render(<><nav>places</nav><LazyView what="Write"><View /></LazyView></>);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Couldn't load Write\. Check your connection/);
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    expect(screen.getByText('places')).toBeTruthy();
  });

  test('an error inside the view names the view', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = () => { throw new Error('no strings'); };
    render(<LazyView what="the tab view"><Broken /></LazyView>);
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn't show the tab view: no strings/);
    expect(new PartLoadError('x', null)).toBeInstanceOf(Error);
  });
});
