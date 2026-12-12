// W4 Library UI: the song count while a delete is written, and what Restore says.
import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import LibraryPlace from '../LibraryPlace';
import { createLibraryStore, memoryBackend, type LibraryBackend } from '../store';
import { blankScore } from '../../write/templates';

const C = { track: 0, bar: 0, beat: 0, string: 0 };
const noop = () => {};

describe('LibraryPlace', () => {
  it('the Songs count stays right while a committed delete is still being written', async () => {
    const be = memoryBackend();
    const slow: LibraryBackend = { ...be, deleteSong: () => new Promise<void>(() => {}) }; // never finishes
    const store = createLibraryStore(slow);
    await store.ready();
    await store.saveWork('s-1', { ...blankScore('guitar'), title: 'One' }, C);
    await store.saveWork('s-2', { ...blankScore('guitar'), title: 'Two' }, C);
    render(<LibraryPlace store={store} openSongId={null} onOpenWrite={noop} onOpenChart={noop} onPlaySet={noop} />);
    expect(screen.getByRole('tab', { name: /Songs/ }).textContent).toBe('Songs (2)');
    fireEvent.click(screen.getByRole('button', { name: 'More for One' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('tab', { name: /Songs/ }).textContent).toBe('Songs (1)');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Dismiss' })); });
    expect(screen.getByRole('tab', { name: /Songs/ }).textContent).toBe('Songs (1)');
  });
  it('Restore names what it skipped and the setlists it brought in', async () => {
    const store = createLibraryStore(memoryBackend());
    await store.ready();
    const stamp = new Date().toISOString();
    const text = JSON.stringify({
      app: 'chord-sheet-maker', kind: 'library', v: 1, exportedAt: stamp, songs: [{ id: 'bad' }],
      setlists: [{ v: 1, id: 'l1', name: 'Set', songIds: [], createdAt: stamp, updatedAt: stamp }],
    });
    const { container } = render(<LibraryPlace store={store} openSongId={null} onOpenWrite={noop} onOpenChart={noop} onPlaySet={noop} />);
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    const file = new File([text], 'backup.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) });
    await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const toast = screen.getByRole('status').textContent ?? '';
    expect(toast).toMatch(/0 new songs, 0 songs updated, 1 new setlist/);
    expect(toast).toMatch(/1 record couldn't be read and was skipped/);
  });
  it('a failed save says so without claiming nothing is kept', async () => {
    const be = memoryBackend();
    const failing: LibraryBackend = { ...be, putSong: () => Promise.reject(new Error('quota')) };
    const store = createLibraryStore(failing);
    await store.ready();
    render(<LibraryPlace store={store} openSongId={null} onOpenWrite={noop} onOpenChart={noop} onPlaySet={noop} />);
    await act(async () => { await store.saveWork('s1', { ...blankScore('guitar'), title: 'One' }, C); });
    expect(screen.getByRole('alert').textContent).toMatch(/last change couldn't be saved/);
    expect(screen.getByRole('alert').textContent).not.toMatch(/won't keep songs/);
  });
});
