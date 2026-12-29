// The notation view's life: OSMD loads with the first score, each container gets its own
// instance, and nothing is drawn while the chart is off screen (it is 0 wide there).
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useOsmd } from '../useOsmd';

const made: FakeOsmd[] = [];
class FakeOsmd {
  AutoResizeEnabled = true;
  Zoom = 1;
  text = '';
  draws = 0;
  constructor(readonly host: HTMLElement) { made.push(this); }
  async load(text: string) { this.text = text; }
  render() { this.draws += 1; this.host.innerHTML = `<svg data-text="${this.text}"></svg>`; }
}
vi.mock('opensheetmusicdisplay', () => ({ OpenSheetMusicDisplay: FakeOsmd }));

let width = 400;
const good = { isValidXml: true, isMusicXml: true };
const none = new Set<string>();

function View({ text, mode, onScreen = true }: { text: string; mode: 'notation' | 'tab'; onScreen?: boolean }) {
  const { containerRef, renderError } = useOsmd({
    loadedXmlText: text, diagnostics: good, rehearsalTexts: none, visible: mode === 'notation' && onScreen,
  });
  return <>{mode === 'notation' && <div data-testid="score" ref={containerRef} />}<p>{renderError}</p></>;
}
const drawn = () => screen.getByTestId('score').querySelector('svg')?.getAttribute('data-text') ?? null;

beforeEach(() => {
  made.length = 0;
  width = 400;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
});
afterEach(() => vi.restoreAllMocks());

describe('useOsmd', () => {
  test('no score, no instance; the first score makes one and draws', async () => {
    const { rerender } = render(<View text="" mode="notation" />);
    await act(async () => {});
    expect(made).toHaveLength(0);
    rerender(<View text="one" mode="notation" />);
    await waitFor(() => expect(drawn()).toBe('one'));
    expect(made).toHaveLength(1);
  });

  test('back from the Tab view the notation is drawn again, in the new container', async () => {
    const { rerender } = render(<View text="one" mode="notation" />);
    await waitFor(() => expect(drawn()).toBe('one'));
    rerender(<View text="one" mode="tab" />);
    await act(async () => {});
    rerender(<View text="one" mode="notation" />);
    await waitFor(() => expect(drawn()).toBe('one'));
    expect(made).toHaveLength(2);
    expect(made[0].AutoResizeEnabled).toBe(false); // the old one leaves window resizes alone
  });

  test('a score opened while another view shows is the one drawn on return', async () => {
    const { rerender } = render(<View text="one" mode="notation" />);
    await waitFor(() => expect(drawn()).toBe('one'));
    rerender(<View text="two" mode="tab" />);
    await act(async () => {});
    rerender(<View text="two" mode="notation" />);
    await waitFor(() => expect(drawn()).toBe('two'));
  });

  test('off screen it stays as it is, and only a new width draws it again', async () => {
    const { rerender } = render(<View text="one" mode="notation" />);
    await waitFor(() => expect(drawn()).toBe('one'));
    await act(async () => { await new Promise((r) => requestAnimationFrame(r)); }); // the first fit to width
    await act(async () => {});
    const before = made[0].draws;

    width = 0;
    rerender(<View text="one" mode="notation" onScreen={false} />);
    await act(async () => {});
    expect(made[0].AutoResizeEnabled).toBe(false); // a rotation now must not draw at 0
    made[0].render(); // OSMD's resize timer, started before the view was covered
    expect(made[0].draws).toBe(before);
    width = 400;
    rerender(<View text="one" mode="notation" />);
    await act(async () => {});
    expect(made[0].AutoResizeEnabled).toBe(true);
    expect(made[0].draws).toBe(before);

    width = 0;
    rerender(<View text="one" mode="notation" onScreen={false} />);
    await act(async () => {});
    width = 800;
    rerender(<View text="one" mode="notation" />);
    await waitFor(() => expect(made[0].draws).toBe(before + 1));
    expect(made).toHaveLength(1);
  });
});
