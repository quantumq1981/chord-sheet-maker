import { useState } from 'react';
import { APP_NAMES, appPath, type FamilyApp } from '../family/familyContract';
import Sheet from './Sheet';

/** The whole suite, in the same order in every app (docs/FAMILY-DESIGN.md §4). */
const FAMILY_LIST: ReadonlyArray<readonly [FamilyApp, string]> = [
  ['bandleaderhq', 'Set lists, gigs, players and Stage Mode.'],
  ['tab-translator-pro', 'Reads chords and tab from recordings, scans, PDFs and Guitar Pro files.'],
  ['chord-sheet-maker', 'Write and edit scores and tab, and hear them played.'],
  ['chord-sheet-maker-pro', 'Lays out, plays, prints and performs the chart.'],
];

/** The app's name and About. No PRO pill: that is how this app and Chord Sheet Maker Pro differ at a glance. */
export default function Masthead() {
  const [about, setAbout] = useState(false);
  return (
    <header className="masthead">
      <span className="bmp-title">Chord Sheet Maker</span>
      <button type="button" className="btn-quiet" aria-haspopup="dialog" onClick={() => setAbout(true)}>About</button>
      <Sheet open={about} title="About" onClose={() => setAbout(false)}>
        <p>Chord Sheet Maker, part of Band Maverick Pro. Your work stays on this device. Two things send it out, only when you use them: Ask Claude sends your score to Claude, and Full notation from a scan sends the scan to the server you set up.</p>
        <ul className="family-list">
          {FAMILY_LIST.map(([app, what]) => (
            <li key={app}>
              {app === 'chord-sheet-maker'
                ? <strong>{APP_NAMES[app]}</strong>
                : <a href={appPath(app, window.location.origin)}>{APP_NAMES[app]}</a>}
              <span>{what}{app === 'chord-sheet-maker' ? ' You are here.' : ''}</span>
            </li>
          ))}
        </ul>
      </Sheet>
    </header>
  );
}
