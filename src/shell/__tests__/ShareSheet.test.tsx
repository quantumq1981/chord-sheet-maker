import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ShareSheet from '../ShareSheet';
import PlacesNav from '../PlacesNav';
import { buildShareGroups } from '../shareModel';

describe('ShareSheet', () => {
  const groups = buildShareGroups({ mode: 'alphatab', hasXml: false, hasGp: true, hasChart: false, hasChordText: true });

  it('shows the main row first and folds Advanced', () => {
    const { container } = render(<ShareSheet open title="Share" groups={groups} onClose={() => {}} onRow={() => {}} />);
    const buttons = Array.from(container.querySelectorAll('button')).map((b) => b.textContent ?? '');
    expect(buttons[1]).toMatch(/^Open in Chord Sheet Maker Pro/);
    expect(container.querySelector('details.share-group--folded summary')?.textContent).toBe('Advanced');
  });

  it('draws every row it is given, Save to Band Maverick Pro second', () => {
    const { container } = render(<ShareSheet open title="Share" groups={groups} onClose={() => {}} onRow={() => {}} />);
    const labels = Array.from(container.querySelectorAll('.share-row__label')).map((e) => e.textContent);
    expect(labels).toEqual(groups.flatMap((g) => g.rows.map((r) => r.label)));
    expect(labels[1]).toBe('Save to Band Maverick Pro');
    expect(container.querySelectorAll('.share-main:not(.share-main--second)')).toHaveLength(1); // one main action
  });

  it('reports the row that was tapped', () => {
    const onRow = vi.fn();
    render(<ShareSheet open title="Share" groups={groups} onClose={() => {}} onRow={onRow} />);
    fireEvent.click(screen.getByText('MIDI'));
    expect(onRow).toHaveBeenCalledWith('midi');
  });

  it('closes from its close button', () => {
    const onClose = vi.fn();
    render(<ShareSheet open title="Share" groups={groups} onClose={onClose} onRow={() => {}} />);
    fireEvent.click(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('PlacesNav', () => {
  it('marks the current place and keeps Chart off until a file is open', () => {
    const onGo = vi.fn();
    render(<PlacesNav current="open" chartReady={false} onGo={onGo} />);
    const open = screen.getByRole('button', { name: 'Open' });
    const chart = screen.getByRole('button', { name: 'Chart' });
    expect(open.getAttribute('aria-current')).toBe('page');
    expect((chart as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(open);
    expect(onGo).toHaveBeenCalledWith('open');
  });
});
