import { lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';
import {
  convertMusicXmlToChordPro,
  extractMusicXmlTextFromFile,
  getDefaultConvertOptions,
  type ChordBracketStyle,
  type ChordProFormatMode,
  type RepeatStrategy,
} from './converters/musicXMLtochordpro';
import { musicXMLToVexTabScore, getScoreNotePositions, type VexTabScore, type NotePositionMap } from './converters/musicXMLtoVexFlow';
import AlphaTabControls from './components/AlphaTabControls';
import FretboardPositionsPanel from './components/FretboardPositionsPanel';
import type { AlphaTabUiSettings } from './types/alphatab';
import type * as alphaTabNS from '@coderline/alphatab';
import {
  sniffFormatFromBytes,
  isMusicXmlFormat,
  isChordChartFormat,
  isGuitarProFormat,
  isPdfFormat,
  isPowerTabFormat,
  isMidiFormat,
  isAudioFormat,
  asSourceFormat,
} from './ingest/sniffFormat';
import type { SourceFormat } from './ingest/sniffFormat';
import { ptbToVexTabScore, ptbTuningToNoteNames } from './converters/powerTabConverter';
import {
  gpScoreToChordPro,
  gpScoreTrackNames,
  gpScoreNotePositions,
} from './converters/guitarProConverter';
import { parseChordChart } from './parsers/chordProParser';
import { parseUgAscii } from './parsers/ugAsciiParser';
import type { ChordChartDocument } from './models/ChordChartModel';
import type { UnifiedSongModel } from './types/unifiedSongModel';
import SongAnalyticsPanel from './components/SongAnalyticsPanel';
import ChordChart, { transposeChord, type EnharmonicPreference } from './renderers/ChordChart';
import {
  extractRehearsalMarkTexts,
  repositionRehearsalMarksBetweenSystems,
} from './utils/rehearsalMarkLayout';
import {
  getRenderedSvgs,
  triggerBlobDownload,
  serializeSvg,
  stitchSvgsToSingle,
  stitchCanvases,
  svgToCanvas,
  canvasToBlob,
  alphaTabSvgsToPageCanvases,
} from './utils/svgRaster';
import { useOsmd } from './hooks/useOsmd';
import { useTranspose } from './hooks/useTranspose';
import OmrImportPanel from './components/OmrImportPanel';
import Masthead from './shell/Masthead';
import PracticeAudioPanel from './components/PracticeAudioPanel';
import {
  createOmrJob,
  getOmrArtifactPath,
  getOmrJobError,
  getOmrJobResult,
  getOmrJobStatus,
  parseOmrError,
  postSyncProcess,
  resolveOmrUrl,
} from './services/omrApi';
import type {
  OMRJobResultResponse,
  OMRProcessingMode,
  OmrApiError,
  OmrArtifactLinks,
  OmrJobStatus,
  OmrLogs,
  OmrSummary,
} from './types/omr';
import { loadMusicXmlFromString } from './utils/loadMusicXmlFromString';
import { DEFAULT_STAVE_PROFILE, DEFAULT_SCALE } from './utils/platform';
import Icon from './shell/Icon';
import PlacesNav from './shell/PlacesNav';
import Sheet from './shell/Sheet';
import ShareSheet from './shell/ShareSheet';
import { currentPlace, type PlaceId } from './shell/places';
import LazyView from './shell/LazyView';
import { loadChartPdfTools, loadOnce, loadPdfTools, loadScoreIo } from './shell/lazyLibs';
import type { WriteSeed } from './write/WritePlace';
import { claimPlayback, releasePlayback } from './shell/audioSession';
import { midiImportSummary, midiToEditScore, planMidi, type MidiPartChoice, type MidiPlan } from './write/midiFile';
import MidiImportSheet from './write/MidiImportSheet';
import AudioImportSheet, { type AudioPick } from './write/AudioImportSheet';
import { audioSummary, type AudioReadResult } from './audio/notesFromAudio';
import { buildChartEnvelope, buildDecodeEnvelope, channelUrl, CHANNELS, readHubRef, type HubRef, type HubSongMeta } from './family/familyContract';
import { sendToHub } from './family/familyInbox';
import { hubArtifact, songFromChart, songFromScore, type HubSource } from './shell/hubSave';
import { pageKind, sendPageToScan } from './shell/scanHandoff';
import { EDIT_HANDOFF_KEY, EDIT_HANDOFF_PARAM, parseEditEnvelope, senderName } from './shell/editHandoff';
import type { Cursor, EditScore } from './write/model';
import LibraryPlace from './library/LibraryPlace';
import { createLibraryStore, idbBackend, migrateWriteSlot, syncWriteSlot } from './library/store';
import { newId, setlistSongs } from './library/model';
import { loadSaved } from './write/view';
import { buildShareGroups, type ShareRowId } from './shell/shareModel';
import { settingsGroupsFor } from './shell/settingsModel';

// The views that bring a big library with them download when they are first opened.
const AlphaTabRenderer = lazy(loadOnce(() => import('./renderers/AlphaTabRenderer'), 'the score view'));
const VexFlowTabRenderer = lazy(loadOnce(() => import('./renderers/VexFlowTabRenderer'), 'the tab view'));
const WritePlace = lazy(loadOnce(() => import('./write/WritePlace'), 'Write'));
const StageModeModal = lazy(loadOnce(() => import('./stage/StageModeModal'), 'Stage Mode'));

// ─── Types ────────────────────────────────────────────────────────────────────

type AppMode = 'empty' | 'notation' | 'chord-chart' | 'tablature' | 'alphatab';

type Diagnostics = {
  isValidXml: boolean;
  isMusicXml: boolean;
  parseError?: string;
  rootName: string;
  version: string;
  parts: number;
  measures: number;
  notes: number;
  harmonies: number;
  hasKey: boolean;
  hasTime: boolean;
  hasDivisions: boolean;
};

type PdfPageSize = 'letter' | 'a4';
type PrintPageSize = PdfPageSize;

type ExportFeedback = {
  type: 'success' | 'error';
  message: string;
};

type ChordProModeUi = 'auto' | 'lyrics-inline' | 'grid-only' | 'fakebook';
type ChordProBracketUi = 'separate' | 'combined';
type ChordProRepeatUi = 'none' | 'simple-unroll';

type ChordProEnharmonicUi = 'auto' | 'flats' | 'sharps';

type ChordProUiState = {
  barsPerLine: number;
  mode: ChordProModeUi;
  chordBracketStyle: ChordProBracketUi;
  repeatStrategy: ChordProRepeatUi;
  enharmonicStyle: ChordProEnharmonicUi;
  jazzSymbols: boolean;
};

// ─── File-accept string ───────────────────────────────────────────────────────
// Use "*" (no filter) so iOS shows all file types in the picker.
// Guitar Pro files have no registered MIME type / UTI, so iOS greys them out
// when a strict accept list is used. Our sniffFormat handles bad types with an
// error message, so it is safe to accept everything here.
const FILE_INPUT_ACCEPT = '*';


const OMR_FILE_INPUT_ACCEPT = ['.pdf', '.png', '.jpg', '.jpeg', 'application/pdf', 'image/png', 'image/jpeg'].join(',');

// ─── Guitar tuning presets ────────────────────────────────────────────────────

const TUNING_PRESETS: Record<string, string[]> = {
  'Standard (EADGBe)':  ['E4', 'B3', 'G3', 'D3', 'A2', 'E2'],
  'Drop D (DADGBe)':    ['E4', 'B3', 'G3', 'D3', 'A2', 'D2'],
  'Open G (DGDGBd)':    ['D4', 'B3', 'G3', 'D3', 'G2', 'D2'],
  'Open D (DADf#Ad)':   ['D4', 'A3', 'F#3', 'D3', 'A2', 'D2'],
  'Open E (EBE G#Be)':  ['E4', 'B3', 'G#3', 'E3', 'B2', 'E2'],
  'DADGAD':             ['D4', 'A3', 'G3', 'D3', 'A2', 'D2'],
  'Half Step Down (Eb)':['Eb4','Bb3','Gb3','Db3','Ab2','Eb2'],
  'Bass (EADGb)':       ['G2', 'D2', 'A1', 'E1'],
};
const OMR_ALLOWED_EXTENSIONS = new Set(['pdf', 'png', 'jpg', 'jpeg']);
const OMR_POLL_MS_FAST = 2000;
const OMR_POLL_MS_SLOW = 4500;
const OMR_POLL_SLOWDOWN_AFTER_MS = 30000;

// ─── OSMD helpers ─────────────────────────────────────────────────────────────

const PRINT_ZOOM = 1.0;


function applyPrintProfile(osmd: OpenSheetMusicDisplay, pageSize: PrintPageSize): void {
  // setPageFormat handles all internal dimension/margin values in OSMD's own coordinate
  // system. Do NOT override PageWidth/PageHeight/margins after this call — those properties
  // use OSMD abstract units, not inches or mm, and passing inch values would make each
  // "page" ~20× too narrow, producing dozens of near-empty pages in the output.
  osmd.setPageFormat(pageSize === 'letter' ? 'Letter_P' : 'A4_P');
}

function restoreDisplayMode(osmd: OpenSheetMusicDisplay): void {
  osmd.setPageFormat('Endless');
}

// ─── General helpers ──────────────────────────────────────────────────────────

function getBaseFilename(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'score';
  const parts = cleaned.split('.');
  if (parts.length === 1) return cleaned;
  parts.pop();
  return parts.join('.') || 'score';
}


function getOmrSourceType(file: File): 'pdf' | 'image' | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!OMR_ALLOWED_EXTENSIONS.has(ext)) return null;
  return ext === 'pdf' ? 'pdf' : 'image';
}

async function fetchTextOrArrayBuffer(response: Response): Promise<{ xmlText?: string; mxlBuffer?: ArrayBuffer }> {
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('zip') || contentType.includes('application/vnd.recordare.musicxml')) {
    return { mxlBuffer: await response.arrayBuffer() };
  }
  return { xmlText: await response.text() };
}


function parseXmlWithDiagnostics(xmlText: string): { doc: Document; diagnostics: Diagnostics } {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');

  const parserErrorNode =
    doc.querySelector('parsererror') ?? doc.getElementsByTagName('parsererror').item(0);

  if (parserErrorNode) {
    const errorText = parserErrorNode.textContent?.trim();
    return {
      doc,
      diagnostics: {
        isValidXml: false, isMusicXml: false,
        parseError: errorText ? errorText.slice(0, 300) : 'Invalid XML',
        rootName: 'error', version: 'n/a',
        parts: 0, measures: 0, notes: 0, harmonies: 0,
        hasKey: false, hasTime: false, hasDivisions: false,
      },
    };
  }

  const root = doc.documentElement;
  const rootName = root?.nodeName ?? 'unknown';
  const isMusicXml = rootName === 'score-partwise' || rootName === 'score-timewise';

  if (!isMusicXml) {
    return {
      doc,
      diagnostics: {
        isValidXml: true, isMusicXml: false, rootName, version: 'n/a',
        parts: 0, measures: 0, notes: 0, harmonies: 0,
        hasKey: false, hasTime: false, hasDivisions: false,
      },
    };
  }

  const queryCount = (selector: string) => doc.querySelectorAll(selector).length;

  return {
    doc,
    diagnostics: {
      isValidXml: true, isMusicXml: true, parseError: undefined,
      rootName, version: root?.getAttribute('version') ?? 'n/a',
      parts: queryCount('part'),
      measures: queryCount('measure'),
      notes: queryCount('note'),
      harmonies: queryCount('harmony'),
      hasKey: doc.querySelector('attributes > key') !== null,
      hasTime: doc.querySelector('attributes > time') !== null,
      hasDivisions: doc.querySelector('attributes > divisions') !== null,
    },
  };
}

const FIFTHS_MAJOR_KEYS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'] as const;
const FIFTHS_MINOR_KEYS = ['Abm', 'Ebm', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm', 'Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m', 'A#m'] as const;

function transposeKeyDisplayFromXml(xmlText: string, semitones: number, pref: EnharmonicPreference = 'auto'): string | null {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const keyEl = doc.querySelector('attributes > key');
  if (!keyEl) return null;
  const fifths = Number.parseInt(keyEl.querySelector('fifths')?.textContent ?? '', 10);
  if (!Number.isFinite(fifths) || fifths < -7 || fifths > 7) return null;
  const mode = (keyEl.querySelector('mode')?.textContent ?? 'major').trim().toLowerCase();
  const keyTable = mode === 'minor' ? FIFTHS_MINOR_KEYS : FIFTHS_MAJOR_KEYS;
  const starting = keyTable[fifths + 7];
  if (!starting) return null;
  return transposeChord(starting, semitones, pref);
}

function buildChordProOptionsFromUI(uiState: ChordProUiState) {
  const defaultOptions = getDefaultConvertOptions();
  const formatModeMap: Record<ChordProModeUi, ChordProFormatMode> = {
    auto: 'auto', 'lyrics-inline': 'lyrics-inline', 'grid-only': 'grid-only', fakebook: 'fakebook',
  };
  const bracketStyleMap: Record<ChordProBracketUi, ChordBracketStyle> = {
    separate: 'separate', combined: 'combined',
  };
  const repeatMap: Record<ChordProRepeatUi, RepeatStrategy> = {
    none: 'none', 'simple-unroll': 'simple-unroll',
  };

  return {
    ...defaultOptions,
    barsPerLine: uiState.barsPerLine,
    formatMode: formatModeMap[uiState.mode],
    chordBracketStyle: bracketStyleMap[uiState.chordBracketStyle],
    repeatStrategy: repeatMap[uiState.repeatStrategy],
    barlineStyle: 'pipes' as const,
    wrapPolicy: 'bars-per-line' as const,
    enharmonicStyle: uiState.enharmonicStyle,
    jazzSymbols: uiState.jazzSymbols,
  };
}

/** The file name a Library song gets when shown in Chart. */
const chartFileName = (score: EditScore) => `${(score.title || 'Untitled').replace(/[^\w\- ]+/g, '').trim() || 'Untitled'}.gp`;

function deriveProFilename(loadedFilename: string): string {
  const trimmed = loadedFilename.trim();
  if (!trimmed) return 'song.pro';
  const lower = trimmed.toLowerCase();
  if (lower.endsWith('.musicxml')) return `${trimmed.slice(0, -'.musicxml'.length)}.pro`;
  if (lower.endsWith('.xml') || lower.endsWith('.mxl')) return `${trimmed.slice(0, -4)}.pro`;
  // For chord chart files already in a text format, keep the base name
  const dot = trimmed.lastIndexOf('.');
  return dot > 0 ? `${trimmed.slice(0, dot)}.pro` : `${trimmed}.pro`;
}

/** Serialize a ChordChartDocument back to canonical ChordPro text. */
function serializeChordProFromDocument(doc: ChordChartDocument, transposeSteps: number, uiState: ChordProUiState, enharmonicPref: EnharmonicPreference = 'auto'): { text: string; warnings: string[] } {
  const lines: string[] = [];
  const warnings: string[] = [];

  if (doc.title)    lines.push(`{title: ${doc.title}}`);
  if (doc.artist)   lines.push(`{artist: ${doc.artist}}`);
  if (doc.subtitle) lines.push(`{subtitle: ${doc.subtitle}}`);
  if (doc.key) {
    const displayKey = transposeSteps !== 0 ? transposeChord(doc.key, transposeSteps, enharmonicPref) : doc.key;
    lines.push(`{key: ${displayKey}}`);
  }
  if (doc.capo)  lines.push(`{capo: ${doc.capo}}`);
  if (doc.tempo) lines.push(`{tempo: ${doc.tempo}}`);
  if (doc.time)  lines.push(`{time: ${doc.time}}`);

  const isGridOnly = uiState.mode === 'grid-only';
  const isCombinedBracket = uiState.chordBracketStyle === 'combined';

  if (!isGridOnly && uiState.barsPerLine !== 4) {
    warnings.push('Bars-per-line currently applies to Grid Only mode for text-chart imports.');
  }

  for (const section of doc.sections) {
    lines.push('');
    if (section.type !== 'unknown') {
      const directive = section.type === 'chorus' ? 'chorus'
        : section.type === 'verse' ? 'verse'
        : section.type === 'bridge' ? 'bridge'
        : section.type === 'grid' ? 'grid'
        : section.type;
      if (section.label) {
        lines.push(`{start_of_${directive}: ${section.label}}`);
      } else {
        lines.push(`{start_of_${directive}}`);
      }
    }

    for (const line of section.lines) {
      // Grid lines from pipe-bar-grid source: always serialize as | chord | chord | ...
      // This preserves the original structure regardless of export mode.
      if (line.isGrid) {
        const chords = line.tokens
          .filter((token) => token.kind === 'chord')
          .map((token) => (transposeSteps !== 0 ? transposeChord(token.text, transposeSteps, enharmonicPref) : token.text));
        if (chords.length === 0) continue;
        lines.push('| ' + chords.join(' | ') + ' |');
        continue;
      }

      if (isGridOnly) {
        const chords = line.tokens
          .filter((token) => token.kind === 'chord')
          .map((token) => (transposeSteps !== 0 ? transposeChord(token.text, transposeSteps, enharmonicPref) : token.text));
        if (chords.length === 0) continue;
        const chunked: string[] = [];
        for (let i = 0; i < chords.length; i += uiState.barsPerLine) {
          chunked.push(chords.slice(i, i + uiState.barsPerLine).join(' '));
        }
        lines.push(chunked.join(' | '));
        continue;
      }

      const parts: string[] = [];
      for (let index = 0; index < line.tokens.length; index += 1) {
        const token = line.tokens[index];
        if (token.kind === 'chord') {
          const displayed = transposeSteps !== 0 ? transposeChord(token.text, transposeSteps, enharmonicPref) : token.text;
          const nextToken = line.tokens[index + 1];
          if (isCombinedBracket && nextToken?.kind === 'lyric') {
            parts.push(`[${displayed} ${nextToken.text}]`);
            index += 1;
          } else {
            parts.push(`[${displayed}]`);
          }
        } else if (token.kind === 'lyric') {
          parts.push(token.text);
        } else if (token.kind === 'comment') {
          parts.push(`{comment: ${token.text}}`);
        }
      }
      lines.push(parts.join(''));
    }

    if (section.type !== 'unknown') {
      const directive = section.type === 'chorus' ? 'chorus'
        : section.type === 'verse' ? 'verse'
        : section.type === 'bridge' ? 'bridge'
        : section.type === 'grid' ? 'grid'
        : section.type;
      lines.push(`{end_of_${directive}}`);
    }
  }

  return { text: lines.join('\n').trimStart(), warnings };
}

function parseTempoFromMusicXml(xmlText: string): string | undefined {
  if (!xmlText.trim()) return undefined;
  try {
    const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
    const parserErrorNode =
      doc.querySelector('parsererror') ?? doc.getElementsByTagName('parsererror').item(0);
    if (parserErrorNode) return undefined;

    const soundTempo = doc.querySelector('sound[tempo]')?.getAttribute('tempo')?.trim();
    if (soundTempo) return soundTempo;

    const perMinute = doc.querySelector('metronome > per-minute')?.textContent?.trim();
    if (perMinute) return perMinute;

    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Returns true when a raw text string (stored as a lyric token) looks like a
 * chord-only grid line, e.g. "| D#m7 | C#/F |" or "Am  G7  C  F".
 * These arise in ChordPro/UG files where pipe-grid lines aren't bracket-encoded.
 */
function isChordGridText(text: string): boolean {
  // Strip repeat markers and pipes, then check if most tokens look like chords
  const cleaned = text.replace(/\|:/g, '').replace(/:\|/g, '').replace(/\|/g, ' ').trim();
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;
  // A token "looks like a chord" if it starts with a note letter (A-G),
  // is a repeat-bar symbol (%), or is a common chord-notation token.
  const chordLike = tokens.filter(
    (t) => /^[A-G][^\s]*$/.test(t) || t === '%' || t === 'x2' || t === 'x3' || t === 'x4',
  );
  return chordLike.length >= 1 && chordLike.length / tokens.length >= 0.55;
}

/**
 * Convert a raw chord-grid lyric text to a CSMPN-friendly chord line:
 * - Preserve |: and :| repeat markers
 * - Remove lone | bar separators (replaced by spaces)
 */
function lyricTextToCsmpnLine(text: string, transposeSteps: number, enharmonicPref: EnharmonicPreference = 'auto'): string {
  const RSTART = '\x00RS\x00';
  const REND = '\x00RE\x00';
  return text
    .replace(/\|:/g, RSTART)
    .replace(/:\|/g, REND)
    .replace(/\|/g, ' ')
    .replace(new RegExp(RSTART, 'g'), '|:')
    .replace(new RegExp(REND, 'g'), ':|')
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => {
      if (t === '|:' || t === ':|' || t === '%' || /^x\d+$/.test(t)) return t;
      // Attempt transposition; if it fails (non-chord token) return as-is
      if (transposeSteps !== 0) {
        try { return transposeChord(t, transposeSteps, enharmonicPref); } catch { return t; }
      }
      return t;
    })
    .join(' ');
}

function buildCsmpnFromChartDocument(
  doc: ChordChartDocument,
  transposeSteps: number,
  fallbackTitle: string,
  enharmonicPref: EnharmonicPreference = 'auto',
): string {
  const title = doc.title || fallbackTitle || 'Untitled';
  const style = doc.subtitle || 'Fake Book';
  const tempo = doc.tempo || '';
  const time = doc.time || '';
  const rawKey = doc.key ?? '';
  const key = rawKey && transposeSteps !== 0 ? transposeChord(rawKey, transposeSteps, enharmonicPref) : rawKey;

  const out: string[] = [
    `Title: ${title}`,
    `Style: ${style}`,
    `Tempo: ${tempo}`.trimEnd(),
    `Time: ${time}`,
    `Key: ${key}`,
    '',
  ];

  const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  for (const section of doc.sections) {
    const label = section.label
      || (section.type !== 'unknown' ? capitalize(section.type) : '');
    if (label) out.push(`- ${label}`);

    for (const line of section.lines) {
      // Primary path: line has explicit chord tokens (e.g. [Am]lyrics format)
      const chordTokens = line.tokens.filter((t) => t.kind === 'chord');
      if (chordTokens.length > 0) {
        const chords = chordTokens.map((t) =>
          transposeSteps !== 0 ? transposeChord(t.text, transposeSteps, enharmonicPref) : t.text,
        );
        out.push(chords.join(' '));
        continue;
      }

      // Fallback: line is all-lyric tokens — may be a pipe-grid chord line
      // (common in UG/ChordPro files where | C | G | Am | is stored as lyric text)
      const allLyric = line.tokens.every((t) => t.kind === 'lyric');
      if (allLyric) {
        const text = line.tokens.map((t) => t.text).join('');
        if (isChordGridText(text)) {
          out.push(lyricTextToCsmpnLine(text, transposeSteps, enharmonicPref));
        }
      }
    }
    out.push('');
  }

  return out.join('\n').trimEnd();
}

function buildCsmpnFakeBookSource(fakeBookText: string, fallbackTitle: string, tempo?: string): string {
  const lines = fakeBookText
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);

  const extractHeaderValue = (prefix: string) => {
    const match = lines.find((line) => line.toLowerCase().startsWith(prefix.toLowerCase()));
    if (!match) return '';
    return match.slice(prefix.length).trim();
  };

  const title = extractHeaderValue('Title:') || fallbackTitle || 'Untitled';
  const style = extractHeaderValue('Style:') || 'Fake Book';
  const time = extractHeaderValue('Time:') || '';
  const key = extractHeaderValue('Key:') || '';

  const bodyStartIndex = lines.findIndex((line) =>
    !line.startsWith('Title:') &&
    !line.startsWith('Style:') &&
    !line.startsWith('Time:') &&
    !line.startsWith('Key:'),
  );
  const bodyLines = bodyStartIndex >= 0 ? lines.slice(bodyStartIndex) : [];

  return [
    `Title: ${title}`,
    `Style: ${style}`,
    `Tempo: ${tempo ?? ''}`.trimEnd(),
    `Time: ${time}`,
    `Key: ${key}`,
    '',
    ...bodyLines,
  ].join('\n').trimEnd();
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function App() {
  // ── Mode ──
  const [appMode, setAppMode] = useState<AppMode>('empty');

  // ── Shared ──
  const [loadedFilename, setLoadedFilename] = useState('');
  const [exportFeedback, setExportFeedback] = useState<ExportFeedback | null>(null);
  // A success toast goes by itself (as Write's do); an error stays until the next action.
  useEffect(() => {
    if (exportFeedback?.type !== 'success') return;
    const t = window.setTimeout(() => setExportFeedback(null), 8000);
    return () => window.clearTimeout(t);
  }, [exportFeedback]);

  // ── OMR integration state ──
  const [omrFile, setOmrFile] = useState<File | null>(null);
  const [omrValidationMessage, setOmrValidationMessage] = useState('');
  const [omrSubmissionInFlight, setOmrSubmissionInFlight] = useState(false);
  const [omrJobId, setOmrJobId] = useState('');
  const [omrJobStatus, setOmrJobStatus] = useState<OmrJobStatus | null>(null);
  const [omrProgressMessage, setOmrProgressMessage] = useState('');
  const [omrMode, setOmrMode] = useState<OMRProcessingMode>('sync');
  const [omrSummary, setOmrSummary] = useState<OmrSummary | null>(null);
  const [omrLogs, setOmrLogs] = useState<OmrLogs | null>(null);
  const [omrInlineMusicXml, setOmrInlineMusicXml] = useState('');
  const [omrArtifacts, setOmrArtifacts] = useState<OmrArtifactLinks>({});
  const [omrFailure, setOmrFailure] = useState<OmrApiError | null>(null);
  const [omrUiError, setOmrUiError] = useState('');
  const omrPollingTimerRef = useRef<number | null>(null);
  const omrPollStartedAtRef = useRef<number>(0);

  // ── Notation (OSMD) mode state ──
  // OSMD instance/refs, zoom, renderError, renderedPageCount and the render
  // effect live in the useOsmd hook (called below, once its inputs exist).
  const chartRef = useRef<HTMLElement | null>(null);
  const [loadedXmlText, setLoadedXmlText] = useState('');
  const [pristineXmlText, setPristineXmlText] = useState('');
  const [isMxl, setIsMxl] = useState(false);
  const [pdfPageSize, setPdfPageSize] = useState<PdfPageSize>('letter');
  const [isDragging, setIsDragging] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfFilename, setPdfFilename] = useState('score.pdf');
  const [chordProUi, setChordProUi] = useState<ChordProUiState>({
    barsPerLine: 4, mode: 'auto', chordBracketStyle: 'separate', repeatStrategy: 'none',
    enharmonicStyle: 'auto', jazzSymbols: false,
  });

  // ── Chord-chart mode state ──
  const [chartDocument, setChartDocument] = useState<ChordChartDocument | null>(null);
  const [songModel, setSongModel] = useState<UnifiedSongModel | null>(null);
  // transpose state + the debounced MusicXML transpose effect live in useTranspose
  // (called below, after pristineXmlText / setLoadedXmlText are available).
  const [detectedFormatLabel, setDetectedFormatLabel] = useState('');
  const [chartTwoColumn, setChartTwoColumn] = useState(false);
  const [chartFontSize, setChartFontSize] = useState(100);
  /** Raw source text of the loaded chart — used by Stage Mode chord stripping. */
  const [chartSourceText, setChartSourceText] = useState('');
  const [stageModeOpen, setStageModeOpen] = useState(false);
  /**
   * Lyric source fed to Stage Mode, populated on-open by `openStageMode()` so
   * notation/AlphaTab modes can reuse the existing chord-stripping engine.
   * ChordPro `[Chord]lyric` is the shared lingua franca.
   */
  const [stageLyricsSource, setStageLyricsSource] = useState<
    { text: string; format: SourceFormat } | null
  >(null);

  // ── Tablature mode state ──
  const [tabTuning, setTabTuning] = useState<string[]>(TUNING_PRESETS['Standard (EADGBe)']);
  const [tabTuningPreset, setTabTuningPreset] = useState('Standard (EADGBe)');
  const [tabFontSize, setTabFontSize] = useState(12);
  const [tabMeasuresPerRow, setTabMeasuresPerRow] = useState(4);
  const [tabPartIndex, setTabPartIndex] = useState(0);
  const [tabRenderError, setTabRenderError] = useState('');
  const [tabScoreData, setTabScoreData] = useState<VexTabScore | null>(null);

  // ── AlphaTab mode state ──
  const [alphaTabSettings, setAlphaTabSettings] = useState<AlphaTabUiSettings>({
    display: { staveProfile: DEFAULT_STAVE_PROFILE, layoutMode: 'page', barsPerRow: -1, scale: DEFAULT_SCALE },
    enablePlayer: false,
    partIndex: 0,
  });
  const [alphaTabRenderError, setAlphaTabRenderError] = useState('');
  const [alphaTabNotePositions, setAlphaTabNotePositions] = useState<NotePositionMap[]>([]);
  const [alphaTabFullscreen, setAlphaTabFullscreen] = useState(false);
  // ── Shell: places, Share sheet, Chart settings, playback ──
  const [placeChoice, setPlaceChoice] = useState<PlaceId>('chart');
  const [writeSeed, setWriteSeed] = useState<WriteSeed | null>(null);
  // ─── Library (W4): every piece of Write work is a song; setlists play through in Chart ───
  const library = useMemo(() => createLibraryStore(idbBackend()), []);
  const [openSongId, setOpenSongId] = useState<string | null>(() => {
    try { return loadSaved(localStorage)?.id ?? null; } catch { return null; }
  });
  useEffect(() => {
    let storage: Storage | undefined;
    try { storage = localStorage; } catch { storage = undefined; }
    void migrateWriteSlot(library, storage).then((id) => { if (id) setOpenSongId(id); });
    void library.ready();
  }, [library]);
  const libraryState = useSyncExternalStore(library.subscribe, library.snapshot);
  // The song open in Write renamed or restored in the Library: Write's reload copy takes it, so
  // opening Write doesn't save the old copy back over it.
  useEffect(() => {
    try { syncWriteSlot(localStorage, libraryState.songs); } catch { /* no storage: nothing to sync */ }
  }, [libraryState.songs]);
  // ── Which Band Maverick Pro song the open work came from (Phase H) ──
  // It arrives with a hand-off and stays with the piece of work, never with a file name: Chart has it for the file it
  // shows, a Library song keeps it. Whoever loads a file that belongs to a song sets nextHubRef first; loadFile takes it
  // once, so any other file opened starts without one.
  const [chartHub, setChartHub] = useState<HubRef | null>(null);
  const nextHubRef = useRef<HubRef | null>(null);
  const workHubs = useRef(new Map<string, HubRef>()); // new Write work not in the Library yet
  /** A new piece of Write work that came from `hub`: its id, for the seed. */
  const seedSong = useCallback((hub: HubRef | null | undefined): { songId?: string } => {
    if (!hub) return {};
    const songId = newId('s');
    workHubs.current.set(songId, hub);
    return { songId };
  }, []);
  const hubOfSong = useCallback(
    (id: string): HubRef | null => workHubs.current.get(id) ?? readHubRef(library.snapshot().songs.find((x) => x.id === id)?.hub),
    [library],
  );
  const onWriteWork = useCallback((id: string, score: EditScore | null, cursor?: Cursor) => {
    if (!score || !cursor) { setOpenSongId(null); return; }
    setOpenSongId(id);
    void library.saveWork(id, score, cursor, workHubs.current.get(id));
  }, [library]);
  const [playSet, setPlaySet] = useState<{ setlistId: string; index: number } | null>(null);
  // The file name Play set loaded last: any other file opened ends the set.
  const setFileRef = useRef<string | null>(null);
  // Open MIDI as tab: the file waits here while its parts and tunings are chosen.
  const [midiPick, setMidiPick] = useState<{ plan: MidiPlan; bytes: Uint8Array; stem: string } | null>(null);
  const [audioPick, setAudioPick] = useState<AudioPick | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [practiceOpen, setPracticeOpen] = useState(false);
  const alphaTabApiRef = useRef<alphaTabNS.AlphaTabApi | null>(null);
  const pendingPlayRef = useRef(false);
  const [playerState, setPlayerState] = useState<'stopped' | 'loading' | 'playing' | 'paused'>('stopped');
  const [playerTime, setPlayerTime] = useState('');

  // ── Guitar Pro file state ──
  const [gpFileBuffer, setGpFileBuffer] = useState<ArrayBuffer | null>(null);
  const [gpVersion, setGpVersion] = useState('');         // e.g. "4.06", "3.00"
  const [gpTracks, setGpTracks] = useState<string[]>([]);
  const [gpChordProText, setGpChordProText] = useState('');
  const [gpChordProWarnings, setGpChordProWarnings] = useState<string[]>([]);
  const [gpKeyRoot, setGpKeyRoot] = useState<string | null>(null);
  // Stable Uint8Array view — only recreated when gpFileBuffer changes, not on every render.
  // Without this, every App re-render (e.g. from onScoreLoaded state updates) creates a new
  // object, causing AlphaTabRenderer's fileData effect to fire and cancel the ongoing worker render.
  const gpFileBytes = useMemo(
    () => (gpFileBuffer ? new Uint8Array(gpFileBuffer) : undefined),
    [gpFileBuffer],
  );

  // ── Derived: XML diagnostics ──
  const parsedXml = useMemo(() => {
    if (!loadedXmlText) return null;
    return parseXmlWithDiagnostics(loadedXmlText);
  }, [loadedXmlText]);

  const diagnostics = parsedXml?.diagnostics ?? null;

  const xmlWarnings = useMemo(() => {
    if (!diagnostics) return [] as string[];
    if (!diagnostics.isValidXml) return ['Invalid MusicXML/XML (parse error).'];
    if (!diagnostics.isMusicXml) return ['XML is valid but not MusicXML.'];
    const list: string[] = [];
    if (diagnostics.harmonies === 0) list.push('No chord symbols (<harmony>) found — showing notation only.');
    if (!diagnostics.hasKey) list.push('No key signature found — key may be inferred.');
    if (!diagnostics.hasTime) list.push('No time signature found — time may be inferred.');
    if (!diagnostics.hasDivisions) list.push('No <divisions> found — rhythmic rendering may be unreliable.');
    return list;
  }, [diagnostics]);

  // ── Tab score computation ──
  // Re-runs only when XML, tuning, or selected part changes.
  const tabScore = useMemo<VexTabScore | null>(() => {
    if (!loadedXmlText || !diagnostics?.isMusicXml) return null;
    return musicXMLToVexTabScore(loadedXmlText, tabTuning, tabPartIndex);
  }, [loadedXmlText, tabTuning, tabPartIndex, diagnostics?.isMusicXml]);

  // Sync computed score into state so the renderer gets it reactively
  useEffect(() => { setTabScoreData(tabScore); }, [tabScore]);

  // ── AlphaTab: all-positions note map ──
  // For MusicXML: computed via heuristic fret-assignment from the XML.
  // For GP files: populated by onScoreLoaded callback (exact positions from file).
  const alphaTabNotePositionsComputed = useMemo<NotePositionMap[]>(() => {
    if (gpFileBuffer) return []; // GP positions come from onScoreLoaded
    if (!loadedXmlText || !diagnostics?.isMusicXml) return [];
    return getScoreNotePositions(loadedXmlText, tabTuning, alphaTabSettings.partIndex);
  }, [gpFileBuffer, loadedXmlText, tabTuning, alphaTabSettings.partIndex, diagnostics?.isMusicXml]);

  useEffect(() => {
    setAlphaTabNotePositions(alphaTabNotePositionsComputed);
  }, [alphaTabNotePositionsComputed]);

  // Unique rehearsal-mark labels for the loaded score. Parsed once per file and
  // reused across the display render and every export/print render so the SVG
  // post-processing pass never has to re-parse the MusicXML string.
  const rehearsalTexts = useMemo(
    () => extractRehearsalMarkTexts(loadedXmlText),
    [loadedXmlText],
  );

  // ── OSMD notation rendering (instance lifecycle, render effect, zoom) ──
  const {
    containerRef, osmdRef, didAutoFitRef, xmlLoadedRef,
    setZoom, adjustZoom, fitWidth,
    renderError, setRenderError,
    renderedPageCount, setRenderedPageCount,
  } = useOsmd({
    loadedXmlText, diagnostics, rehearsalTexts,
    visible: appMode === 'notation' && currentPlace(appMode, placeChoice) === 'chart',
  });

  // ── Transpose state + debounced MusicXML transpose pipeline ──
  const {
    transposeSemitones, setTransposeSemitones,
    transposeEnharmonic, setTransposeEnharmonic,
    transposeWarnings, setTransposeWarnings,
    adjustTranspose,
  } = useTranspose({ pristineXmlText, setLoadedXmlText });

  // GP files: wire transpose semitones into AlphaTab settings so the renderer
  // re-applies notation.transpositionPitches and re-renders.
  // MusicXML files use transposeMusicXML() at the XML level instead.
  useEffect(() => {
    if (!gpFileBuffer) return;
    setAlphaTabSettings((prev) => ({ ...prev, transposeSemitones }));
  }, [transposeSemitones, gpFileBuffer]);

  // ── PDF blob cleanup ──
  useEffect(() => {
    return () => { if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl); };
  }, [pdfBlobUrl]);

  useEffect(() => {
    return () => {
      if (omrPollingTimerRef.current !== null) {
        window.clearTimeout(omrPollingTimerRef.current);
      }
    };
  }, []);

  const stopOmrPolling = useCallback(() => {
    if (omrPollingTimerRef.current !== null) {
      window.clearTimeout(omrPollingTimerRef.current);
      omrPollingTimerRef.current = null;
    }
  }, []);

  const resetOmrState = useCallback(() => {
    stopOmrPolling();
    setOmrFile(null);
    setOmrValidationMessage('');
    setOmrSubmissionInFlight(false);
    setOmrJobId('');
    setOmrJobStatus(null);
    setOmrProgressMessage('');
    setOmrSummary(null);
    setOmrLogs(null);
    setOmrInlineMusicXml('');
    setOmrArtifacts({});
    setOmrFailure(null);
    setOmrUiError('');
  }, [stopOmrPolling]);

  // A page read by the notation server becomes the open score. The Guitar Pro bytes of the file before it have to go:
  // every export, Edit and Save prefers them to the MusicXML on screen.
  const showScannedScore = useCallback((xml: string, x: { mxl: boolean; filename: string; label: string; message: string }) => {
    didAutoFitRef.current = false;
    setLoadedFilename(x.filename);
    setChartHub(null);
    setPristineXmlText(xml);
    setIsMxl(x.mxl);
    setGpFileBuffer(null);
    setGpVersion('');
    setGpTracks([]);
    setGpChordProText('');
    setGpChordProWarnings([]);
    setRenderError('');
    setExportFeedback({ type: 'success', message: x.message });
    setChartDocument(null);
    setSongModel(null);
    setTransposeWarnings([]);
    setDetectedFormatLabel(x.label);
    setAppMode('notation');
  }, []);

  const loadOmrResultIntoNotation = useCallback(async (result: OMRJobResultResponse['result'], jobId: string) => {
    if (!result) throw new Error('Invalid result payload: missing result object.');
    const selectedUrl = result.musicxmlUrl ?? result.mxlUrl;
    if (!selectedUrl) throw new Error('Invalid result payload: no musicxmlUrl or mxlUrl.');

    const resolvedUrl = resolveOmrUrl(selectedUrl);
    const response = await fetch(resolvedUrl);
    if (!response.ok) throw new Error(`Result download failed: ${await parseOmrError(response)}`);

    const { xmlText, mxlBuffer } = await fetchTextOrArrayBuffer(response);
    let parsedXmlText = xmlText ?? '';
    let loadedFromMxl = false;

    if (mxlBuffer) {
      const inferredFilename = `omr-${jobId}.mxl`;
      const mxlFile = new File([mxlBuffer], inferredFilename, { type: 'application/zip' });
      const extracted = await extractMusicXmlTextFromFile(mxlFile);
      parsedXmlText = extracted.xmlText;
      loadedFromMxl = true;
    }

    if (!parsedXmlText.trim()) throw new Error('Invalid result payload: empty MusicXML data.');

    showScannedScore(parsedXmlText, {
      mxl: loadedFromMxl,
      filename: `omr-${jobId}.${loadedFromMxl ? 'mxl' : 'musicxml'}`,
      label: loadedFromMxl ? 'MXL (OMR)' : 'MusicXML (OMR)',
      message: 'OMR conversion completed and score loaded.',
    });
  }, [showScannedScore]);

  const fetchOmrFailure = useCallback(async (jobId: string) => {
    try {
      const payload = await getOmrJobError(jobId);
      if (!payload?.error) return;
      setOmrFailure(payload.error);
      if (payload.error.logUrl) {
        setOmrArtifacts((prev) => ({ ...prev, logUrl: payload.error?.logUrl }));
      }
    } catch {
      // best effort only
    }
  }, []);

  const pollOmrJob = useCallback(async (jobId: string) => {
    try {
      const statusPayload = await getOmrJobStatus(jobId);
      setOmrJobStatus(statusPayload.status);
      setOmrProgressMessage(statusPayload.progress?.message ?? statusPayload.status);

      if (statusPayload.status === 'completed') {
        stopOmrPolling();
        const resultPayload = await getOmrJobResult(jobId);
        const links: OmrArtifactLinks = {
          musicxmlUrl: resultPayload.result?.musicxmlUrl ?? undefined,
          mxlUrl: resultPayload.result?.mxlUrl ?? undefined,
          logUrl: getOmrArtifactPath(jobId, 'log'),
          summaryUrl: getOmrArtifactPath(jobId, 'summary'),
        };
        setOmrArtifacts(links);
        setOmrSummary(resultPayload.result?.summary ?? null);
        setOmrLogs(resultPayload.result?.logs ?? null);
        await loadOmrResultIntoNotation(resultPayload.result, jobId);
        return;
      }

      if (statusPayload.status === 'failed') {
        stopOmrPolling();
        await fetchOmrFailure(jobId);
        return;
      }

      const elapsed = Date.now() - omrPollStartedAtRef.current;
      const interval = elapsed >= OMR_POLL_SLOWDOWN_AFTER_MS ? OMR_POLL_MS_SLOW : OMR_POLL_MS_FAST;
      omrPollingTimerRef.current = window.setTimeout(() => {
        void pollOmrJob(jobId);
      }, interval);
    } catch (error) {
      stopOmrPolling();
      const message = error instanceof Error ? error.message : String(error);
      setOmrUiError(`Polling failure: ${message}`);
    }
  }, [fetchOmrFailure, loadOmrResultIntoNotation, stopOmrPolling]);

  // ── Clear all ──
  const clearAll = useCallback(() => {
    setAppMode('empty');
    setLoadedFilename('');
    setChartHub(null);
    setRenderError('');
    setExportFeedback(null);
    // Notation
    setLoadedXmlText('');
    setPristineXmlText('');
    setIsMxl(false);
    setZoom(1);
    setRenderedPageCount(0);
    setPdfBlobUrl(null);
    setPdfFilename('score.pdf');
    xmlLoadedRef.current = '';
    if (containerRef.current) containerRef.current.innerHTML = '';
    // Chart
    setChartDocument(null);
    setChartSourceText('');
    setStageModeOpen(false);
    setStageLyricsSource(null);
    setSongModel(null);
    setTransposeSemitones(0);
    setTransposeWarnings([]);
    setDetectedFormatLabel('');
    // Tablature
    setTabScoreData(null);
    setTabRenderError('');
    setTabPartIndex(0);
    // AlphaTab
    setAlphaTabRenderError('');
    setAlphaTabNotePositions([]);
    setAlphaTabSettings({
      display: { staveProfile: DEFAULT_STAVE_PROFILE, layoutMode: 'page', barsPerRow: -1, scale: DEFAULT_SCALE },
      enablePlayer: false,
      partIndex: 0,
      printProfile: false,
    });
    // Guitar Pro
    setGpFileBuffer(null);
    setGpVersion('');
    setGpTracks([]);
    setGpChordProText('');
    setGpChordProWarnings([]);
    setGpKeyRoot(null);
    // OMR
    resetOmrState();
  }, [resetOmrState]);

  // ── File loading ──
  // A page this app can't read (a photo, a scanned PDF): offered to Tab Translator Pro's Scan 📷
  // (`ttp:decode:v1`, intent "scan" — docs/HANDOFF-CONTRACT.md), which reads chord symbols on the device.
  const [scanOffer, setScanOffer] = useState<File | null>(null);
  const [scanSending, setScanSending] = useState(false);
  const readPageInScan = useCallback(async (file: File) => {
    setScanSending(true);
    try { await sendPageToScan(file); }
    catch (error) { setRenderError(error instanceof Error ? error.message : String(error)); setScanSending(false); }
  }, [setRenderError]);
  const onScanFileInput = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void readPageInScan(file);
  }, [readPageInScan]);

  const loadFile = useCallback(async (file: File) => {
    setScanOffer(null);
    const hub = nextHubRef.current;
    nextHubRef.current = null;
    try {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const detected = sniffFormatFromBytes(bytes, file.name);

      if (isAudioFormat(detected)) {
        // ── Recording path (W6 part 2): listen, then tempo / meter / tuning (AudioImportSheet → openAudio) ──
        setAudioPick({ bytes: arrayBuffer, stem: getBaseFilename(file.name) || 'Untitled' });
        return;
      }

      if (isMidiFormat(detected)) {
        // ── MIDI path (W3): choose parts and tunings first (MidiImportSheet → openMidi) ──
        const stem = getBaseFilename(file.name) || 'Untitled';
        setMidiPick({ plan: planMidi(bytes, { title: stem }), bytes, stem });
        return;
      }

      if (isMusicXmlFormat(detected)) {
        // ── Notation path ──
        const { filename, xmlText, isMxl: loadedFromMxl } =
          await extractMusicXmlTextFromFile(file);
        didAutoFitRef.current = false;
        setLoadedFilename(filename);
        setChartHub(hub);
        setPristineXmlText(xmlText);
        setIsMxl(loadedFromMxl);
        setRenderError('');
        setExportFeedback(null);
        // Clear chord-chart state
        setChartDocument(null);
        setSongModel(null);
        setDetectedFormatLabel(detected.format === 'mxl' ? 'MXL' : 'MusicXML');
        setTransposeWarnings([]);
        setGpFileBuffer(null);
        setGpVersion('');
        setGpTracks([]);
        setGpChordProText('');
        setGpChordProWarnings([]);
        setAppMode('notation');

      } else if (isGuitarProFormat(detected)) {
        // ── Guitar Pro path ──
        setLoadedFilename(file.name);
        setChartHub(hub);
        setGpFileBuffer(arrayBuffer);
        setGpVersion(detected.version);
        setGpTracks([]);          // populated by onScoreLoaded after AlphaTab parses
        setGpChordProText('');
        setGpChordProWarnings([]);
        setAlphaTabRenderError('');
        setAlphaTabNotePositions([]);
        setAlphaTabSettings(prev => ({ ...prev, partIndex: 0 }));
        setRenderError('');
        setExportFeedback(null);
        // Clear MusicXML + chord-chart state
        setLoadedXmlText('');
        setPristineXmlText('');
        setIsMxl(false);
        setRenderedPageCount(0);
        setPdfBlobUrl(null);
        setChartDocument(null);
        setSongModel(null);
        setTransposeWarnings([]);
        setDetectedFormatLabel(`Guitar Pro ${detected.version}`);
        if (containerRef.current) containerRef.current.innerHTML = '';
        xmlLoadedRef.current = '';
        setAppMode('alphatab');

      } else if (isPowerTabFormat(detected)) {
        // ── Power Tab path ──
        const { score, tuningMidi } = ptbToVexTabScore(arrayBuffer);
        const tuningNotes = ptbTuningToNoteNames(tuningMidi);

        setLoadedFilename(file.name);
        setChartHub(hub);
        setTabScoreData(score);
        setTabTuning(tuningNotes);
        setTabTuningPreset('Custom');
        setTabPartIndex(0);
        setTabRenderError('');
        setDetectedFormatLabel('Power Tab');
        setRenderError('');
        setExportFeedback(null);
        // Clear all other state
        setLoadedXmlText('');
        setPristineXmlText('');
        setIsMxl(false);
        setRenderedPageCount(0);
        setPdfBlobUrl(null);
        setChartDocument(null);
        setSongModel(null);
        setTransposeWarnings([]);
        setGpFileBuffer(null);
        setGpVersion('');
        setGpTracks([]);
        setGpChordProText('');
        setGpChordProWarnings([]);
        if (containerRef.current) containerRef.current.innerHTML = '';
        xmlLoadedRef.current = '';
        setAppMode('tablature');

      } else if (isChordChartFormat(detected)) {
        // ── Chord-chart path ──
        const text = new TextDecoder('utf-8').decode(bytes);

        // ascii_tab has no ChordPro-syntax source format; map to chordpro so
        // parseChordChart renders the content (tab lines appear as plain text).
        const sourceFormat = detected.format === 'ascii_tab'
          ? 'chordpro'
          : asSourceFormat(detected)!;
        const doc = parseChordChart(text, sourceFormat);

        // Unified Song Model — analytics for any text-based chord/tab file
        setSongModel(parseUgAscii(text, { title: doc.title, artist: doc.artist }));

        const formatLabels: Record<string, string> = {
          chordpro: 'ChordPro',
          ultimateguitar: 'Ultimate Guitar',
          'chords-over-words': 'Chords over Words',
          ascii_tab: 'ASCII Tab',
        };

        setLoadedFilename(file.name);
        setChartHub(hub);
        setChartDocument(doc);
        setChartSourceText(text);
        setDetectedFormatLabel(formatLabels[detected.format] ?? detected.format);
        setTransposeWarnings([]);
        setRenderError('');
        setExportFeedback(null);
        // Clear notation state
        setLoadedXmlText('');
        setPristineXmlText('');
        setIsMxl(false);
        setRenderedPageCount(0);
        setPdfBlobUrl(null);
        if (containerRef.current) containerRef.current.innerHTML = '';
        xmlLoadedRef.current = '';
        setAppMode('chord-chart');

      } else if (isPdfFormat(detected)) {
        // ── PDF text-extraction path ──
        // Lazy-load pdfjs-dist only when a PDF is actually dropped, keeping it
        // out of the main bundle for users who never use this path.
        setRenderError('');
        const { extractPdfText } = await import('./utils/extractPdfText');
        const extracted = await extractPdfText(arrayBuffer);
        const trimmed = extracted.trim();

        if (trimmed.length < 50) {
          setRenderError('This PDF has no text to read — it looks scanned. Tab Translator Pro\'s Scan can read the chord symbols on it.');
          setScanOffer(file);
          return;
        }

        // Re-detect the format of the extracted text
        const extractedBytes = new TextEncoder().encode(trimmed);
        const redetected = sniffFormatFromBytes(extractedBytes, file.name.replace(/\.pdf$/i, '.txt'));

        if (!isChordChartFormat(redetected)) {
          setRenderError(
            'PDF text extracted but no chord chart content recognised. ' +
            'For a printed lead sheet or chord chart, Tab Translator Pro\'s Scan reads the chord symbols.'
          );
          return;
        }

        const pdfSourceFormat = redetected.format === 'ascii_tab'
          ? 'chordpro'
          : asSourceFormat(redetected)!;
        const pdfDoc = parseChordChart(trimmed, pdfSourceFormat);
        setSongModel(parseUgAscii(trimmed, { title: pdfDoc.title, artist: pdfDoc.artist }));

        const pdfFormatLabels: Record<string, string> = {
          chordpro: 'PDF → ChordPro',
          ultimateguitar: 'PDF → Ultimate Guitar',
          'chords-over-words': 'PDF → Chord Chart',
          ascii_tab: 'PDF → ASCII Tab',
        };

        setLoadedFilename(file.name);
        setChartHub(hub);
        setChartDocument(pdfDoc);
        setChartSourceText(trimmed);
        setDetectedFormatLabel(pdfFormatLabels[redetected.format] ?? 'PDF → Chord Chart');
        setTransposeWarnings([]);
        setRenderError('');
        setExportFeedback(null);
        setLoadedXmlText('');
        setPristineXmlText('');
        setIsMxl(false);
        setRenderedPageCount(0);
        setPdfBlobUrl(null);
        setGpFileBuffer(null);
        setGpVersion('');
        setGpTracks([]);
        setGpChordProText('');
        setGpChordProWarnings([]);
        if (containerRef.current) containerRef.current.innerHTML = '';
        xmlLoadedRef.current = '';
        setAppMode('chord-chart');

      } else if (pageKind(bytes)) {
        setRenderError(`${file.name} is a picture. Tab Translator Pro's Scan can read the chord symbols on it.`);
        setScanOffer(file);
      } else {
        setRenderError(
          'Unsupported file type. Upload .xml / .musicxml / .mxl (notation), ' +
          '.gp / .gp3 / .gp4 / .gp5 / .gpx (Guitar Pro), ' +
          '.ptb (Power Tab), .mid (MIDI), ' +
          '.cho / .chopro / .crd / .pro / .txt (chord chart), ' +
          'or .pdf (selectable-text chord sheet).'
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setRenderError(`Failed to read file: ${message}`);
    }
  }, [chordProUi, transposeSemitones, transposeEnharmonic]);

  const onFileInput = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      await loadFile(file);
      event.target.value = '';
    },
    [loadFile],
  );

  const onDrop = useCallback(
    async (event: React.DragEvent<HTMLElement>) => {
      event.preventDefault();
      setIsDragging(false);
      const file = event.dataTransfer.files?.[0];
      if (!file) return;
      await loadFile(file);
    },
    [loadFile],
  );

  const onOmrFileInput = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    const sourceType = getOmrSourceType(file);
    if (!sourceType) {
      setOmrFile(null);
      setOmrValidationMessage('Unsupported file type. Please choose PDF, PNG, JPG, or JPEG.');
      return;
    }
    setOmrFile(file);
    setOmrValidationMessage('');
    setOmrUiError('');
    setOmrFailure(null);
    event.target.value = '';
  }, []);

  const onOmrDrop = useCallback((event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0] ?? null;
    if (!file) return;
    const sourceType = getOmrSourceType(file);
    if (!sourceType) {
      setOmrFile(null);
      setOmrValidationMessage('Unsupported file type. Please choose PDF, PNG, JPG, or JPEG.');
      return;
    }
    setOmrFile(file);
    setOmrValidationMessage('');
    setOmrUiError('');
    setOmrFailure(null);
  }, []);

  const submitOmrJob = useCallback(async () => {
    if (!omrFile) {
      setOmrValidationMessage('Select a PDF/image file before starting OMR.');
      return;
    }
    const sourceType = getOmrSourceType(omrFile);
    if (!sourceType) {
      setOmrValidationMessage('Unsupported file type. Please choose PDF, PNG, JPG, or JPEG.');
      return;
    }

    stopOmrPolling();
    setOmrSubmissionInFlight(true);
    setOmrUiError('');
    setOmrFailure(null);
    setOmrSummary(null);
    setOmrLogs(null);
    setOmrArtifacts({});

    try {
      if (omrMode === 'sync') {
        setOmrJobId('sync');
        setOmrJobStatus('running_omr');
        setOmrProgressMessage('Running quick process...');
        const response = await postSyncProcess(omrFile);
        if (response.status !== 'completed') {
          setOmrFailure(response.error ?? { message: 'Sync process did not complete successfully.' });
          setOmrJobStatus('failed');
          return;
        }
        const parsedXmlText = loadMusicXmlFromString(response.musicxml ?? '');
        showScannedScore(parsedXmlText, {
          mxl: false,
          filename: `omr-sync-${getBaseFilename(omrFile.name)}.musicxml`,
          label: 'MusicXML (OMR Sync)',
          message: 'OMR quick process completed and score loaded.',
        });
        setOmrInlineMusicXml(parsedXmlText);
        setOmrJobStatus('completed');
        setOmrProgressMessage('Completed');
        setOmrSummary(response.summary ?? null);
        setOmrLogs(response.logs ?? null);
        return;
      }

      const created = await createOmrJob(omrFile, sourceType);
      setOmrJobId(created.jobId);
      setOmrJobStatus(created.status);
      setOmrProgressMessage('Queued for processing');
      omrPollStartedAtRef.current = Date.now();
      void pollOmrJob(created.jobId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setOmrUiError(message);
      setOmrJobStatus('failed');
    } finally {
      setOmrSubmissionInFlight(false);
    }
  }, [omrFile, omrMode, pollOmrJob, showScannedScore, stopOmrPolling]);

  // ── Notation controls ──
  const adjustAlphaTabZoom = useCallback((delta: number) => {
    setAlphaTabSettings((prev) => ({
      ...prev,
      display: {
        ...prev.display,
        scale: Math.max(0.5, Math.min(2.0, Number((prev.display.scale + delta).toFixed(2)))),
      },
    }));
  }, []);

  // ── Feedback helpers ──
  const showExportError   = useCallback((msg: string) => setExportFeedback({ type: 'error', message: msg }), []);
  const showExportSuccess = useCallback((msg: string) => setExportFeedback({ type: 'success', message: msg }), []);

  const clearPdfOutput = useCallback(() => { setPdfBlobUrl(null); setPdfFilename('score.pdf'); }, []);

  const baseName = getBaseFilename(loadedFilename);

  // ── Notation exports ──
  const downloadXml = useCallback(() => {
    if (!loadedXmlText) { showExportError('Load a file before downloading XML.'); return; }
    try {
      triggerBlobDownload(new Blob([loadedXmlText], { type: 'application/xml;charset=utf-8' }), `${baseName}.xml`);
      showExportSuccess('Downloaded XML.');
    } catch (error) {
      showExportError(`XML download failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [baseName, loadedXmlText, showExportError, showExportSuccess]);

  const downloadDiagnostics = useCallback(() => {
    if (!loadedXmlText) { showExportError('Load a file before downloading diagnostics.'); return; }
    try {
      const payload = { filename: loadedFilename || `${baseName}.xml`, diagnostics, warnings: xmlWarnings, renderError: renderError || null, timestamp: new Date().toISOString() };
      triggerBlobDownload(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }), `${baseName}.diagnostics.json`);
      showExportSuccess('Downloaded diagnostics JSON.');
    } catch (error) {
      showExportError(`Diagnostics export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [baseName, diagnostics, loadedFilename, loadedXmlText, renderError, showExportError, showExportSuccess, xmlWarnings]);

  const exportSvg = useCallback(() => {
    const svgs = getRenderedSvgs(containerRef.current);
    if (svgs.length === 0) { showExportError('No rendered score found.'); return; }
    try {
      const combined = stitchSvgsToSingle(svgs);
      triggerBlobDownload(new Blob([combined], { type: 'image/svg+xml;charset=utf-8' }), `${baseName}.svg`);
      showExportSuccess(`Exported ${svgs.length} page(s) as SVG.`);
    } catch (error) {
      showExportError(`SVG export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [baseName, showExportError, showExportSuccess]);

  const exportPng = useCallback(async () => {
    const svgs = getRenderedSvgs(containerRef.current);
    if (svgs.length === 0) { showExportError('No rendered score found.'); return; }
    try {
      const canvas = await stitchCanvases(svgs, 2);
      const blob = await canvasToBlob(canvas, 'image/png');
      triggerBlobDownload(blob, `${baseName}.png`, true);
      showExportSuccess(`Exported ${svgs.length} page(s) as PNG.`);
    } catch (error) {
      showExportError(`PNG export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [baseName, showExportError, showExportSuccess]);

  // ── Tab exports: grab the VexFlow SVG from the rendered div ──

  const getTabSvgEl = useCallback((): SVGSVGElement | null => {
    // The tab container div holds a single SVG element rendered by VexFlow
    const tabDiv = document.querySelector('.tab-container svg') as SVGSVGElement | null;
    return tabDiv;
  }, []);

  const exportTabSvg = useCallback(() => {
    const svg = getTabSvgEl();
    if (!svg) { showExportError('No tab SVG found. Generate the tab first.'); return; }
    try {
      triggerBlobDownload(
        new Blob([serializeSvg(svg)], { type: 'image/svg+xml;charset=utf-8' }),
        `${baseName}.tab.svg`,
      );
      showExportSuccess('Tab exported as SVG.');
    } catch (err) {
      showExportError(`Tab SVG export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [baseName, getTabSvgEl, showExportError, showExportSuccess]);

  const exportTabPng = useCallback(async () => {
    const svg = getTabSvgEl();
    if (!svg) { showExportError('No tab SVG found. Generate the tab first.'); return; }
    try {
      const canvas = await svgToCanvas(svg, 2);
      const blob = await canvasToBlob(canvas, 'image/png');
      triggerBlobDownload(blob, `${baseName}.tab.png`, true);
      showExportSuccess('Tab exported as PNG.');
    } catch (err) {
      showExportError(`Tab PNG export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [baseName, getTabSvgEl, showExportError, showExportSuccess]);

  const exportTabPdf = useCallback(async () => {
    const svg = getTabSvgEl();
    if (!svg) { showExportError('No tab SVG found. Generate the tab first.'); return; }
    const isLetter = pdfPageSize === 'letter';
    const unit = isLetter ? 'in' : 'mm';
    const format: [number, number] = isLetter ? [8.5, 11] : [210, 297];
    const margin = isLetter ? 0.5 : 12;
    try {
      const canvas = await svgToCanvas(svg, 1.5);
      // Tab is a single page, top-aligned within the printable area.
      const { canvasesToPdfBlob } = await loadPdfTools();
      const blob = canvasesToPdfBlob([canvas], { unit, format, margin, valign: 'top' });
      const url = URL.createObjectURL(blob);
      setPdfBlobUrl(url);
      setPdfFilename(`${baseName}.tab.pdf`);
      showExportSuccess('Tab PDF ready. Tap Open PDF.');
    } catch (err) {
      showExportError(`Tab PDF failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [baseName, getTabSvgEl, pdfPageSize, showExportError, showExportSuccess]);

  const getAlphaTabSvgEls = useCallback((): SVGSVGElement[] => {
    return Array.from(document.querySelectorAll<SVGSVGElement>('.alphatab-container svg')).filter(
      (svg) => {
        // Exclude nested SVGs (inner chunks inside a page-wrapper SVG).
        // AlphaTab nests per-system SVGs inside per-page wrapper SVGs; grabbing
        // all descendants gives duplicate blank/content pairs → double page count.
        if (svg.parentElement?.closest('svg')) return false;
        // Exclude blank background SVGs that contain no rendered notation
        // (they only have rect elements for the page background).
        return svg.querySelector('path, text') !== null;
      },
    );
  }, []);

  const exportAlphaTabSvg = useCallback(() => {
    const svgs = getAlphaTabSvgEls();
    if (svgs.length === 0) { showExportError('No AlphaTab SVG found.'); return; }
    try {
      const combined = stitchSvgsToSingle(svgs);
      triggerBlobDownload(new Blob([combined], { type: 'image/svg+xml;charset=utf-8' }), `${baseName}.alphatab.svg`);
      showExportSuccess(`AlphaTab exported as SVG (${svgs.length} page(s)).`);
    } catch (error) {
      showExportError(`AlphaTab SVG export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [baseName, getAlphaTabSvgEls, showExportError, showExportSuccess]);

  const exportAlphaTabPng = useCallback(async () => {
    const svgs = getAlphaTabSvgEls();
    if (svgs.length === 0) { showExportError('No AlphaTab SVG found.'); return; }
    try {
      const canvas = await stitchCanvases(svgs, 2);
      const blob = await canvasToBlob(canvas, 'image/png');
      triggerBlobDownload(blob, `${baseName}.alphatab.png`, true);
      showExportSuccess(`AlphaTab exported as PNG (${svgs.length} page(s)).`);
    } catch (error) {
      showExportError(`AlphaTab PNG export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [baseName, getAlphaTabSvgEls, showExportError, showExportSuccess]);

  const exportAlphaTabPdf = useCallback(async () => {
    const svgs = getAlphaTabSvgEls();
    if (svgs.length === 0) { showExportError('No AlphaTab SVG found.'); return; }
    const isLetter = pdfPageSize === 'letter';
    const unit = isLetter ? 'in' : 'mm';
    const format: [number, number] = isLetter ? [8.5, 11] : [210, 297];
    const margin = isLetter ? 0.5 : 12; // in or mm
    try {
      // AlphaTab renders many narrow system-strip SVGs, not one-per-page. Stitch them
      // all then slice into page-sized chunks (portrait or landscape auto-detected).
      const { pages, isLandscape } = await alphaTabSvgsToPageCanvases(svgs, isLetter, 1.5);
      if (pages.length === 0) { showExportError('Could not compute page layout for PDF.'); return; }

      const orientation = isLandscape ? 'landscape' : 'portrait';
      const pageFormat: [number, number] = isLandscape
        ? (isLetter ? [11, 8.5] : [297, 210])
        : format;
      // PDF page assembly (fit + centre each page-canvas) lives in canvasesToPdfBlob.
      const { canvasesToPdfBlob } = await loadPdfTools();
      const blob = canvasesToPdfBlob(pages, { unit, format: pageFormat, orientation, margin });
      const url = URL.createObjectURL(blob);
      setPdfBlobUrl(url);
      setPdfFilename(`${baseName}.alphatab.pdf`);
      showExportSuccess(`AlphaTab PDF ready (${pages.length} page(s)). Tap Open PDF.`);
    } catch (error) {
      showExportError(`AlphaTab PDF export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [baseName, getAlphaTabSvgEls, pdfPageSize, showExportError, showExportSuccess]);

  const exportPdf = useCallback(async (maxPages?: number) => {
    const osmd = osmdRef.current;
    if (!osmd) { showExportError('Renderer is not ready yet.'); return; }
    const initialSvgs = getRenderedSvgs(containerRef.current);
    if (initialSvgs.length === 0) { showExportError('No rendered score found.'); return; }

    const isLetter = pdfPageSize === 'letter';
    const unit = isLetter ? 'in' : 'mm';
    const format: [number, number] = isLetter ? [8.5, 11] : [210, 297];
    const margin = isLetter ? 0.5 : 12;
    const zoomSnapshot = osmd.Zoom;

    try {
      applyPrintProfile(osmd, pdfPageSize);
      osmd.Zoom = PRINT_ZOOM;
      osmd.render();
      if (containerRef.current) {
        try {
          repositionRehearsalMarksBetweenSystems(
            containerRef.current, osmd, rehearsalTexts,
          );
        } catch { /* don't block export */ }
      }
      const svgs = getRenderedSvgs(containerRef.current);
      if (svgs.length === 0) throw new Error('No rendered score found after applying print layout.');
      const pagesToExport = typeof maxPages === 'number' ? svgs.slice(0, maxPages) : svgs;

      // Rasterize every page in parallel — the SVG→Image decode inside svgToCanvas
      // is the slow async step and the pages are independent. The PDF page
      // assembly (fit + centre each canvas) lives in canvasesToPdfBlob.
      const canvases = await Promise.all(
        pagesToExport.map((svg) => svgToCanvas(svg, 1.5)),
      );
      const { canvasesToPdfBlob } = await loadPdfTools();
      const blob = canvasesToPdfBlob(canvases, { unit, format, margin });
      const url = URL.createObjectURL(blob);
      setPdfBlobUrl(url);
      setPdfFilename(`${baseName}.pdf`);
      showExportSuccess('PDF ready. Tap Open PDF.');
    } catch (error) {
      showExportError(`PDF export failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      restoreDisplayMode(osmd);
      osmd.Zoom = zoomSnapshot;
      osmd.render();
      if (containerRef.current) {
        try {
          repositionRehearsalMarksBetweenSystems(
            containerRef.current, osmd, rehearsalTexts,
          );
        } catch { /* ignore */ }
      }
    }
  }, [baseName, rehearsalTexts, pdfPageSize, showExportError, showExportSuccess]);

  // Opt-in vector PDF (beta). Mirrors exportPdf's OSMD render orchestration but
  // feeds the SVG pages straight into pdfkit (lazy-loaded) for resolution-
  // independent output. The raster Generate PDF path above is left untouched as
  // the reliable default/fallback.
  const exportVectorPdf = useCallback(async () => {
    const osmd = osmdRef.current;
    if (!osmd) { showExportError('Renderer is not ready yet.'); return; }
    if (getRenderedSvgs(containerRef.current).length === 0) { showExportError('No rendered score found.'); return; }

    const zoomSnapshot = osmd.Zoom;
    try {
      showExportSuccess('Building vector PDF (beta)…');
      applyPrintProfile(osmd, pdfPageSize);
      osmd.Zoom = PRINT_ZOOM;
      osmd.render();
      if (containerRef.current) {
        try {
          repositionRehearsalMarksBetweenSystems(containerRef.current, osmd, rehearsalTexts);
        } catch { /* don't block export */ }
      }
      const svgs = getRenderedSvgs(containerRef.current);
      if (svgs.length === 0) throw new Error('No rendered score found after applying print layout.');
      // Lazy-load the heavy pdfkit-based pipeline only when the user opts in.
      const { svgsToVectorPdfBlob } = await import('./services/vectorPdf');
      const blob = await svgsToVectorPdfBlob(svgs, { pageSize: pdfPageSize });
      const url = URL.createObjectURL(blob);
      setPdfBlobUrl(url);
      setPdfFilename(`${baseName}.vector.pdf`);
      showExportSuccess('Vector PDF (beta) ready. Tap Open PDF.');
    } catch (error) {
      showExportError(`Vector PDF failed: ${error instanceof Error ? error.message : String(error)}. Use Generate PDF for the standard export.`);
    } finally {
      restoreDisplayMode(osmd);
      osmd.Zoom = zoomSnapshot;
      osmd.render();
      if (containerRef.current) {
        try {
          repositionRehearsalMarksBetweenSystems(containerRef.current, osmd, rehearsalTexts);
        } catch { /* ignore */ }
      }
    }
  }, [baseName, rehearsalTexts, pdfPageSize, showExportError, showExportSuccess]);

  const printScore = useCallback(() => {
    const osmd = osmdRef.current;
    if (!osmd || renderedPageCount === 0) { showExportError('No rendered score found.'); return; }
    const zoomSnapshot = osmd.Zoom;

    // Make the printed @page match the selected page size. The static print CSS
    // only declares Letter, so an A4 score would otherwise print on a Letter page.
    const pageStyle = document.createElement('style');
    pageStyle.textContent =
      `@page { size: ${pdfPageSize === 'a4' ? 'A4' : 'letter'} portrait; margin: 15mm 10mm 10mm 10mm; }`;
    document.head.appendChild(pageStyle);

    let restored = false;
    const restoreAfterPrint = () => {
      if (restored) return;
      restored = true;
      window.removeEventListener('afterprint', restoreAfterPrint);
      pageStyle.remove();
      restoreDisplayMode(osmd);
      osmd.Zoom = zoomSnapshot;
      osmd.render();
      if (containerRef.current) {
        try {
          repositionRehearsalMarksBetweenSystems(
            containerRef.current, osmd, rehearsalTexts,
          );
        } catch { /* ignore */ }
      }
    };
    try {
      applyPrintProfile(osmd, pdfPageSize);
      osmd.Zoom = PRINT_ZOOM;
      osmd.render();
      if (containerRef.current) {
        try {
          repositionRehearsalMarksBetweenSystems(
            containerRef.current, osmd, rehearsalTexts,
          );
        } catch { /* don't block print */ }
      }
      window.addEventListener('afterprint', restoreAfterPrint, { once: true });
      window.print();
      setTimeout(restoreAfterPrint, 1000);
    } catch (error) {
      restoreAfterPrint();
      showExportError(`Print failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [rehearsalTexts, pdfPageSize, renderedPageCount, showExportError]);

  const printAlphaTab = useCallback(() => {
    const svgs = getAlphaTabSvgEls();
    if (appMode !== 'alphatab' || svgs.length === 0) {
      showExportError('No AlphaTab score found. Wait for rendering to finish, then try Print.');
      return;
    }
    setAlphaTabFullscreen(false);

    // Open the print window NOW, synchronously within the user-gesture context.
    // Calling window.open() after an await is blocked on mobile Safari.
    const printWin = window.open('', '_blank');
    if (!printWin) {
      showExportError('Pop-up blocked. Allow pop-ups to print, or use Export PDF instead.');
      return;
    }
    printWin.document.write(
      '<html><head><title>Print Score</title></head>' +
      '<body style="background:#fff;padding:2rem;text-align:center;font-family:sans-serif;">' +
      '<p>Preparing print layout…</p></body></html>',
    );

    const isLetter = pdfPageSize === 'letter';
    const marginIn = 0.5;

    // Async: stitch system strips into page-sized images, then write to the opened window.
    alphaTabSvgsToPageCanvases(svgs, isLetter, 2)
      .then(({ pages, isLandscape }) => {
        if (pages.length === 0) {
          showExportError('Print failed: could not compute page layout.');
          try { printWin.close(); } catch { /* ignore */ }
          return;
        }

        // Use explicit physical dimensions so iOS AirPrint scales correctly at 100%.
        const cssSize = isLetter
          ? (isLandscape ? '11in 8.5in'   : '8.5in 11in')
          : (isLandscape ? '297mm 210mm'  : '210mm 297mm');
        const pgW  = isLetter ? (isLandscape ? '11in'  : '8.5in') : (isLandscape ? '297mm' : '210mm');
        const pgH  = isLetter ? (isLandscape ? '8.5in' : '11in')  : (isLandscape ? '210mm' : '297mm');

        const imgs = pages
          .map((c) => `<div class="pg"><img src="${c.toDataURL('image/jpeg', 0.92)}" alt=""></div>`)
          .join('');
        // Wrap each image in a .pg div with exact physical page dimensions so iOS
        // knows the intended scale without the user having to adjust it manually.
        // The inline <script> triggers print once all images have decoded.
        const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Print Score</title>
<style>
@page{size:${cssSize};margin:0}
*{margin:0;padding:0;box-sizing:border-box}
html,body{background:#fff}
.pg{
  width:${pgW};height:${pgH};
  display:flex;align-items:center;justify-content:center;
  padding:${marginIn}in;
  page-break-after:always;break-after:page;
  overflow:hidden
}
.pg:last-child{page-break-after:avoid;break-after:auto}
img{width:100%;height:100%;object-fit:contain;display:block}
@media print{.pg{page-break-after:always;break-after:page}.pg:last-child{page-break-after:avoid;break-after:auto}}
</style>
</head>
<body>
${imgs}
<script>(function(){
function go(){window.focus();window.print();}
if(document.readyState==='complete'){go();}
else{window.addEventListener('load',go,{once:true});}
})();<\/script>
</body>
</html>`;
        printWin.document.open();
        printWin.document.write(html);
        printWin.document.close();
      })
      .catch((err) => {
        showExportError(`Print failed: ${err instanceof Error ? err.message : String(err)}`);
        try { printWin.close(); } catch { /* ignore */ }
      });
  }, [appMode, getAlphaTabSvgEls, pdfPageSize, showExportError]);

  // ── Stage Mode opener (chord-free lyric sheet) ──
  // Resolves the current mode to a ChordPro / text source Stage Mode can
  // strip. MusicXML/GP have no ChordPro until we ask the converter for one,
  // so we run `convertMusicXmlToChordPro` in `lyrics-inline` mode on demand.
  const openStageMode = useCallback(async () => {
    try {
      if (appMode === 'chord-chart' && chartSourceText) {
        setStageLyricsSource({
          text: chartSourceText,
          format: chartDocument?.sourceFormat ?? 'chordpro',
        });
      } else if (appMode === 'alphatab' && gpChordProText) {
        setStageLyricsSource({ text: gpChordProText, format: 'chordpro' });
      } else if ((appMode === 'notation' || appMode === 'tablature' || appMode === 'alphatab') && loadedXmlText) {
        const options = {
          ...buildChordProOptionsFromUI(chordProUi),
          formatMode: 'lyrics-inline' as const,
        };
        const result = await convertMusicXmlToChordPro(
          { filename: loadedFilename, xmlText: loadedXmlText },
          options,
        );
        setStageLyricsSource({ text: result.chordPro, format: 'chordpro' });
      } else {
        showExportError('Load a chart or score before opening Stage Mode.');
        return;
      }
      setStageModeOpen(true);
    } catch (error) {
      showExportError(`Stage Mode failed to extract lyrics: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [appMode, chartSourceText, chartDocument, gpChordProText, loadedXmlText, loadedFilename, chordProUi, showExportError]);

  // ── Open in Chord Sheet Maker Pro (same-origin CSMPN handoff) ──
  // Serializes the current (transposed) chart into a versioned envelope, stores
  // it under a shared localStorage key, and navigates to Pro — which reads the
  // key on load (see docs/HANDOFF-CONTRACT.md). CSMPN is Pro's native format;
  // ChordPro/MusicXML are included as fallbacks. Purely additive: Pro is
  // untouched until it adds the matching receiver.
  const openInPro = useCallback(async () => {
    try {
      const title = getBaseFilename(loadedFilename) || 'Untitled';
      const formats: { csmpn?: string; chordpro?: string; musicxml?: string } = {};

      if (appMode === 'chord-chart' && chartDocument) {
        formats.chordpro = serializeChordProFromDocument(chartDocument, transposeSemitones, chordProUi, transposeEnharmonic).text;
        formats.csmpn = buildCsmpnFromChartDocument(chartDocument, transposeSemitones, title, transposeEnharmonic);
      } else if (loadedXmlText && !gpFileBuffer && appMode !== 'chord-chart') {
        // Cap MusicXML so a large score can't blow the localStorage quota; the
        // lightweight CSMPN/ChordPro always go through.
        if (loadedXmlText.length <= 1_500_000) formats.musicxml = loadedXmlText;
        const opts = buildChordProOptionsFromUI(chordProUi);
        const cp = await convertMusicXmlToChordPro({ filename: loadedFilename, xmlText: loadedXmlText }, opts);
        formats.chordpro = cp.chordPro;
        const fb = await convertMusicXmlToChordPro({ filename: loadedFilename, xmlText: loadedXmlText }, { ...opts, formatMode: 'fakebook' });
        formats.csmpn = buildCsmpnFakeBookSource(fb.chordPro, title, parseTempoFromMusicXml(loadedXmlText));
      } else if (gpFileBuffer && gpChordProText) {
        formats.chordpro = gpChordProText;
        formats.csmpn = buildCsmpnFromChartDocument(parseChordChart(gpChordProText, 'chordpro'), transposeSemitones, title, transposeEnharmonic);
      }

      if (!formats.csmpn && !formats.chordpro && !formats.musicxml) {
        showExportError('Load a chart or score before sending to Pro.');
        return;
      }

      const built = buildChartEnvelope({ title, transposeSemitones, enharmonic: transposeEnharmonic, formats }, { source: 'chord-sheet-maker', hub: chartHub ?? undefined });
      if (!built.ok) { showExportError(built.reason); return; }
      localStorage.setItem(CHANNELS.chart.key, built.json);

      // Both apps are served from the same GitHub Pages origin, so localStorage
      // is shared. Navigate (same tab) to avoid mobile popup blocking after await.
      showExportSuccess('Sent to Pro — opening Chord Sheet Maker Pro…');
      window.location.assign(channelUrl('chart', window.location.origin));
    } catch (error) {
      showExportError(`Open in Pro failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [appMode, chartDocument, loadedXmlText, gpFileBuffer, gpChordProText, loadedFilename, transposeSemitones, transposeEnharmonic, chordProUi, chartHub, showExportError, showExportSuccess]);

  // ── Link a recording in Tab Translator Pro (reverse handoff `ttp:decode:v1`, intent "link") ──
  // Sends the score file itself (the Guitar Pro bytes, or the untransposed MusicXML) to Tab Translator
  // Pro, which opens it and then its Audio panel with the score attached: the user adds a recording
  // and gets the chords read from the audio WITH the score as evidence, on the recording's tempo,
  // with every disagreement listed. Contract: docs/HANDOFF-CONTRACT.md (`intent` is optional).
  const linkInTabTranslator = useCallback(() => {
    try {
      let bytes: Uint8Array | null = null;
      let filename = loadedFilename || 'score';
      if (gpFileBuffer) bytes = new Uint8Array(gpFileBuffer);
      else if (pristineXmlText) {
        bytes = new TextEncoder().encode(pristineXmlText);
        if (isMxl || !/\.(musicxml|xml)$/i.test(filename)) filename = filename.replace(/\.[^.]+$/, '') + '.musicxml';
      }
      if (!bytes) { showExportError('Load a MusicXML or Guitar Pro score first.'); return; }
      const built = buildDecodeEnvelope({ filename, bytes, intent: 'link' }, { source: 'chord-sheet-maker', hub: chartHub ?? undefined });
      if (!built.ok) { showExportError(built.reason); return; }
      localStorage.setItem(CHANNELS.decode.key, built.json);
      showExportSuccess('Sent to Tab Translator Pro — add the recording there…');
      window.location.assign(channelUrl('decode', window.location.origin));
    } catch (error) {
      showExportError(`Link a recording failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [gpFileBuffer, pristineXmlText, isMxl, loadedFilename, chartHub, showExportError, showExportSuccess]);

  const copyChordPro = useCallback(async (text: string) => {
    if (!text) { showExportError('Nothing to copy.'); return; }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', 'true');
        textarea.style.cssText = 'position:fixed;opacity:0';
        document.body.append(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        textarea.remove();
        if (!copied) throw new Error('Copy command was not successful.');
      }
      showExportSuccess('Copied.');
    } catch (error) {
      showExportError(`Copy failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [showExportError, showExportSuccess]);

  const canSharePdf = typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function';

  const sharePdf = useCallback(async () => {
    if (!pdfBlobUrl) { showExportError('Generate PDF first.'); return; }
    if (!canSharePdf) { showExportError('PDF share is not supported in this browser.'); return; }
    try {
      const response = await fetch(pdfBlobUrl);
      const blob = await response.blob();
      const file = new File([blob], pdfFilename, { type: 'application/pdf' });
      if (!navigator.canShare({ files: [file] })) { showExportError('PDF share is not supported in this browser.'); return; }
      await navigator.share({ files: [file], title: pdfFilename });
      showExportSuccess('PDF shared.');
    } catch (error) {
      showExportError(`PDF share failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [canSharePdf, pdfBlobUrl, pdfFilename, showExportError, showExportSuccess]);

  // ── GP → Chord Chart: load extracted ChordPro text into chord-chart mode ──
  const loadGpAsChordChart = useCallback(() => {
    if (!gpChordProText) return;
    const doc = parseChordChart(gpChordProText, 'chordpro');
    setChartDocument(doc);
    setChartSourceText(gpChordProText);
    setDetectedFormatLabel('Guitar Pro (ChordPro)');
    setLoadedXmlText('');
    setPristineXmlText('');
    setIsMxl(false);
    setRenderedPageCount(0);
    setRenderError('');
    setExportFeedback(null);
    setAppMode('chord-chart');
  }, [gpChordProText,
      setChartDocument, setChartSourceText, setDetectedFormatLabel,
      setLoadedXmlText, setPristineXmlText, setIsMxl, setRenderedPageCount, setRenderError,
      setExportFeedback, setAppMode]);

  // ── Chord-chart PDF export ──
  const exportChordChartPdf = useCallback(async () => {
    const chartEl = chartRef.current?.querySelector('.chord-chart') as HTMLElement | null;
    if (!chartEl) { showExportError('No chord chart to export.'); return; }

    const isLetter = pdfPageSize === 'letter';
    const unit = isLetter ? 'in' : 'mm';
    const format: [number, number] = isLetter ? [8.5, 11] : [210, 297];
    const margin = isLetter ? 0.5 : 12;

    try {
      const { html2canvas, jsPDF } = await loadChartPdfTools();
      const canvas = await html2canvas(chartEl, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });

      const pdf = new jsPDF({ orientation: 'portrait', unit, format });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const contentW = pageW - margin * 2;
      const contentH = pageH - margin * 2;

      // pxPerUnit: canvas pixels per inch (or mm)
      const pxPerUnit = canvas.width / contentW;
      const pageCanvasPx = Math.floor(contentH * pxPerUnit);
      const totalPages = Math.ceil(canvas.height / pageCanvasPx);

      for (let p = 0; p < totalPages; p++) {
        if (p > 0) pdf.addPage(format, 'portrait');
        const srcY = p * pageCanvasPx;
        const srcH = Math.min(pageCanvasPx, canvas.height - srcY);
        const slice = document.createElement('canvas');
        slice.width = canvas.width;
        slice.height = srcH;
        slice.getContext('2d')!.drawImage(canvas, 0, srcY, canvas.width, srcH, 0, 0, canvas.width, srcH);
        const imgData = slice.toDataURL('image/jpeg', 0.92);
        pdf.addImage(imgData, 'JPEG', margin, margin, contentW, srcH / pxPerUnit, undefined, 'FAST');
      }

      const blob = pdf.output('blob');
      setPdfBlobUrl(URL.createObjectURL(blob));
      setPdfFilename(`${baseName}.pdf`);
      showExportSuccess('PDF ready. Tap Open PDF.');
    } catch (error) {
      showExportError(`PDF export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [baseName, pdfPageSize, showExportError, showExportSuccess]);

  const printChordChart = useCallback(() => {
    if (!chartDocument) { showExportError('No chord chart loaded.'); return; }
    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      window.removeEventListener('afterprint', restore);
      document.body.classList.remove('printing-chord-chart', 'print-page-letter', 'print-page-a4');
    };
    window.addEventListener('afterprint', restore);
    setTimeout(restore, 10_000);
    document.body.classList.add('printing-chord-chart');
    document.body.classList.add(pdfPageSize === 'a4' ? 'print-page-a4' : 'print-page-letter');
    window.print();
  }, [chartDocument, pdfPageSize, showExportError]);

  // ── Chord-chart controls ──
  const displayTranspose = transposeSemitones;

  const chartExportPreview = useMemo(() => {
    if (!chartDocument) return { text: '', warnings: [] as string[] };
    return serializeChordProFromDocument(chartDocument, transposeSemitones, chordProUi, transposeEnharmonic);
  }, [chartDocument, transposeSemitones, chordProUi, transposeEnharmonic]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        adjustTranspose(1);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        adjustTranspose(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [adjustTranspose]);

  const transposeKeyDisplay = useMemo(() => {
    if (appMode === 'chord-chart') return chartDocument?.key ? transposeChord(chartDocument.key, transposeSemitones, transposeEnharmonic) : null;
    if (gpFileBuffer && gpKeyRoot) return transposeChord(gpKeyRoot, transposeSemitones, transposeEnharmonic);
    if (!pristineXmlText) return null;
    return transposeKeyDisplayFromXml(pristineXmlText, transposeSemitones, transposeEnharmonic);
  }, [appMode, chartDocument?.key, gpFileBuffer, gpKeyRoot, pristineXmlText, transposeSemitones, transposeEnharmonic]);

  // ── Guitar Pro: score loaded callback ──
  // Called by AlphaTabRenderer after ScoreLoader parses the GP file.
  const handleGpScoreLoaded = useCallback((score: alphaTabNS.model.Score) => {
    const names = gpScoreTrackNames(score);
    setGpTracks(names);
    const partIdx = alphaTabSettings.partIndex;
    const { text, warnings } = gpScoreToChordPro(score, partIdx);
    setGpChordProText(text);
    setGpChordProWarnings(warnings);
    const positions = gpScoreNotePositions(score, partIdx);
    setAlphaTabNotePositions(positions);
    // Extract tonic of the first bar's key signature for the transpose display.
    // KeySignature is an enum value from -7 (Cb) to +7 (C#).
    const keySig: number = (score.masterBars?.[0]?.keySignature as number) ?? 0;
    const GP_KEY_ROOTS: Record<number, string> = {
      [-7]: 'Cb', [-6]: 'Gb', [-5]: 'Db', [-4]: 'Ab', [-3]: 'Eb', [-2]: 'Bb', [-1]: 'F',
      0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#',
    };
    setGpKeyRoot(GP_KEY_ROOTS[keySig] ?? null);
  }, [alphaTabSettings.partIndex]);

  // ─── Shell (FAMILY-DESIGN.md): places, Share sheet, Chart settings, playback ───

  const place: PlaceId = currentPlace(appMode, placeChoice);
  // A newly loaded file always lands on its chart.
  // A newly opened file shows in Chart — unless whoever opened it asked for another place
  // (csm:edit:v1 opens in Write): that request is read once here, after the file's state settles.
  const placeAfterLoadRef = useRef<'chart' | 'write' | null>(null);
  useEffect(() => {
    setPlaceChoice(placeAfterLoadRef.current ?? 'chart');
    placeAfterLoadRef.current = null;
    if (loadedFilename !== setFileRef.current) setPlaySet(null);
    setShareOpen(false);
    setSettingsOpen(false);
  }, [loadedFilename]);
  // One spelling choice: the toolbar's sharps/flats also spells the chord text exports.
  useEffect(() => {
    setChordProUi((p) => (p.enharmonicStyle === transposeEnharmonic ? p : { ...p, enharmonicStyle: transposeEnharmonic }));
  }, [transposeEnharmonic]);

  // Each place keeps its own scroll position; a place not seen yet (or Chart after a new file)
  // opens at its top. The page is one scroller shared by every place, so without this a place opened
  // from far down another one (Library → Setlists → Play set) started scrolled past its own top.
  const shownPlaceRef = useRef(place);
  const placeScrollRef = useRef<Partial<Record<PlaceId, number>>>({});
  useEffect(() => {
    const onScroll = () => { placeScrollRef.current[shownPlaceRef.current] = window.scrollY; };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => { delete placeScrollRef.current.chart; }, [loadedFilename]);
  // Layout effect: runs before the scroll event of the switch (the browser clamping a long place's
  // position to a short one's height) is delivered, so that event is never counted for the old place.
  useLayoutEffect(() => {
    if (shownPlaceRef.current === place) return;
    shownPlaceRef.current = place;
    window.scrollTo(0, placeScrollRef.current[place] ?? 0);
  }, [place]);

  const chartMode = appMode === 'empty' ? null : appMode;
  // Only real MusicXML counts (an OpenLyrics or other XML file has no score to export).
  const hasXml = Boolean(loadedXmlText) && !gpFileBuffer && diagnostics?.isMusicXml !== false;
  const hasGp = Boolean(gpFileBuffer);
  const hasChart = appMode === 'chord-chart' && Boolean(chartDocument);
  const hasChordText = hasChart || hasXml || (hasGp && Boolean(gpChordProText));
  const hasTab = appMode === 'tablature' && Boolean(tabScoreData?.measures.length);
  const shareGroups = useMemo(
    () => (chartMode ? buildShareGroups({ mode: chartMode, hasXml, hasGp, hasChart, hasChordText, hasTab, hubSong: Boolean(chartHub), viewTransposed: transposeSemitones !== 0 }) : []),
    [chartMode, hasXml, hasGp, hasChart, hasChordText, hasTab, chartHub, transposeSemitones],
  );
  const settingsGroups = useMemo(
    () => (chartMode ? settingsGroupsFor(chartMode, hasChordText) : []),
    [chartMode, hasChordText],
  );

  /** ChordPro + CSMPN for whatever is loaded (transposed, with the current text-export settings). */
  const buildChordTexts = useCallback(async (): Promise<{ chordpro: string; csmpn: string; warnings: string[] }> => {
    const title = getBaseFilename(loadedFilename) || 'Untitled';
    if (appMode === 'chord-chart' && chartDocument) {
      return {
        chordpro: chartExportPreview.text,
        csmpn: buildCsmpnFromChartDocument(chartDocument, transposeSemitones, title, transposeEnharmonic),
        warnings: chartExportPreview.warnings,
      };
    }
    if (loadedXmlText && !gpFileBuffer) {
      const opts = buildChordProOptionsFromUI(chordProUi);
      const cp = await convertMusicXmlToChordPro({ filename: loadedFilename, xmlText: loadedXmlText }, opts);
      const fb = await convertMusicXmlToChordPro({ filename: loadedFilename, xmlText: loadedXmlText }, { ...opts, formatMode: 'fakebook' });
      return {
        chordpro: cp.chordPro,
        csmpn: buildCsmpnFakeBookSource(fb.chordPro, title, parseTempoFromMusicXml(loadedXmlText)),
        warnings: cp.warnings,
      };
    }
    if (gpChordProText) {
      return {
        chordpro: gpChordProText,
        csmpn: buildCsmpnFromChartDocument(parseChordChart(gpChordProText, 'chordpro'), transposeSemitones, title, transposeEnharmonic),
        warnings: gpChordProWarnings,
      };
    }
    return { chordpro: '', csmpn: '', warnings: [] };
  }, [appMode, chartDocument, chartExportPreview, loadedXmlText, gpFileBuffer, gpChordProText, gpChordProWarnings,
      chordProUi, loadedFilename, transposeSemitones, transposeEnharmonic]);

  /** The AlphaTab Score for MIDI / Guitar Pro / AlphaTex: the one on screen, else parsed from the file. */
  const scoreForExport = useCallback(async () => {
    const live = appMode === 'alphatab' ? alphaTabApiRef.current?.score : null;
    if (live) return live;
    if (gpFileBuffer) return (await loadScoreIo()).loadScoreFromBytes(new Uint8Array(gpFileBuffer));
    if (loadedXmlText) return (await loadScoreIo()).loadScoreFromMusicXml(loadedXmlText);
    throw new Error('Load a MusicXML or Guitar Pro score first.');
  }, [appMode, gpFileBuffer, loadedXmlText]);

  // ─── Write (Phase W2a): Chart → Edit, and Done back to Chart ───
  const canEditScore = Boolean(gpFileBuffer) || (Boolean(loadedXmlText) && diagnostics?.isMusicXml !== false);
  const editChart = useCallback(async () => {
    try {
      const { droppedSummary, fromAlphaTab } = await loadScoreIo();
      const r = fromAlphaTab(await scoreForExport());
      if (!r.score.tracks.length) {
        showExportError('This score has no guitar or bass track to edit as tab.');
        return;
      }
      if (!r.score.title || r.score.title === 'Untitled') r.score.title = getBaseFilename(loadedFilename) || 'Untitled';
      setWriteSeed({ score: r.score, note: droppedSummary(r.dropped) || `Editing ${r.score.title}.`, nonce: Date.now(), ...seedSong(chartHub) });
      setPlaceChoice('write');
    } catch (e) {
      showExportError(e instanceof Error ? e.message : String(e));
    }
  }, [scoreForExport, showExportError, loadedFilename, seedSong, chartHub]);
  const writeDone = useCallback(async (score: EditScore, songId: string) => {
    try {
      const stem = (score.title || 'Untitled').replace(/[^\w\- ]+/g, '').trim() || 'Untitled';
      const bytes = (await loadScoreIo()).editToGpBytes(score);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      nextHubRef.current = hubOfSong(songId);
      await loadFile(new File([copy.buffer], `${stem}.gp`, { type: 'application/octet-stream' }));
      setPlaceChoice('chart');
    } catch (e) {
      showExportError(e instanceof Error ? e.message : String(e));
    }
  }, [loadFile, showExportError, hubOfSong]);

  /** A score shown in Chart: Guitar Pro bytes made from the editor's model, loaded like any .gp. */
  const showInChart = useCallback(async (score: EditScore, songId: string) => {
    const bytes = (await loadScoreIo()).editToGpBytes(score);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    nextHubRef.current = hubOfSong(songId);
    await loadFile(new File([copy.buffer], chartFileName(score), { type: 'application/octet-stream' }));
    setPlaceChoice('chart');
  }, [loadFile, hubOfSong]);
  const openSongInWrite = useCallback((songId: string) => {
    const song = library.snapshot().songs.find((x) => x.id === songId);
    if (!song) return;
    setWriteSeed({ score: song.score, cursor: song.cursor, songId, note: `Opened ${song.score.title.trim() || 'Untitled'}.`, nonce: Date.now() });
    setPlaceChoice('write');
  }, [library]);
  const openSongInChart = useCallback(async (songId: string) => {
    const song = library.snapshot().songs.find((x) => x.id === songId);
    if (!song) return;
    try { await showInChart(song.score, song.id); } catch (e) { showExportError(e instanceof Error ? e.message : String(e)); }
  }, [library, showInChart, showExportError]);
  /** Play set: song `index` of the setlist in Chart (songs deleted since are skipped). */
  const playSetAt = useCallback(async (setlistId: string, index: number) => {
    const snap = library.snapshot();
    const list = snap.setlists.find((l) => l.id === setlistId);
    const songs = list ? setlistSongs(list, snap.songs) : [];
    if (!songs.length) { setPlaySet(null); return; }
    const i = Math.max(0, Math.min(index, songs.length - 1));
    setFileRef.current = chartFileName(songs[i].score);
    try {
      await showInChart(songs[i].score, songs[i].id);
      setPlaySet({ setlistId, index: i });
    } catch (e) {
      showExportError(e instanceof Error ? e.message : String(e));
    }
  }, [library, showInChart, showExportError]);
  const setInfo = useMemo(() => {
    if (!playSet) return null;
    const list = libraryState.setlists.find((l) => l.id === playSet.setlistId);
    if (!list) return null;
    return { name: list.name, count: setlistSongs(list, libraryState.songs).length };
  }, [playSet, libraryState]);

  // Open MIDI as tab: the chosen parts → tab → Guitar Pro bytes → loaded like any .gp.
  const openMidi = useCallback(async (choices: MidiPartChoice[]) => {
    const pick = midiPick;
    if (!pick) return;
    setMidiPick(null);
    try {
      const { score, report } = midiToEditScore(pick.bytes, { title: pick.stem, parts: choices });
      const gp = (await loadScoreIo()).editToGpBytes(score);
      const copy = new Uint8Array(gp.byteLength);
      copy.set(gp);
      await loadFile(new File([copy.buffer], `${pick.stem}.gp`, { type: 'application/octet-stream' }));
      setDetectedFormatLabel('MIDI (read as tab)');
      setExportFeedback({ type: 'success', message: midiImportSummary(report) });
    } catch (e) {
      showExportError(e instanceof Error ? e.message : String(e));
    }
  }, [midiPick, loadFile, showExportError]);

  // Open a recording as tab: the sheet made the score; it goes to Write as a new song.
  const openAudio = useCallback((result: AudioReadResult) => {
    setAudioPick(null);
    setWriteSeed({ score: result.score, cursor: result.cursor, note: audioSummary(result), nonce: Date.now() });
    setPlaceChoice('write');
  }, []);

  // ── csm:edit:v1 (W3 part 3): a score or tab sent here to edit, opened with ?import=edit ──
  // Read and cleared once (a ref, so React's double effect run in dev can't read it twice).
  const editHandoffRead = useRef(false);
  useEffect(() => {
    if (editHandoffRead.current) return;
    editHandoffRead.current = true;
    const params = new URLSearchParams(window.location.search);
    if (params.get('import') !== EDIT_HANDOFF_PARAM) return;
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(EDIT_HANDOFF_KEY);
      localStorage.removeItem(EDIT_HANDOFF_KEY);
    } catch { /* storage blocked: parseEditEnvelope says so */ }
    params.delete('import');
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    const parsed = parseEditEnvelope(raw);
    if (!parsed.ok) { showExportError(parsed.error); return; }
    const from = senderName(parsed.env.source);
    void (async () => {
      try {
        const seed = await (await loadScoreIo()).editSeed(parsed.env);
        const copy = new Uint8Array(seed.chartFile.bytes.byteLength);
        copy.set(seed.chartFile.bytes);
        // Before loadFile, so the load's "show it in Chart" effect sends it where asked.
        placeAfterLoadRef.current = parsed.env.open === 'chart' ? 'chart' : 'write';
        nextHubRef.current = parsed.env.hub ?? null;
        await loadFile(new File([copy.buffer], seed.chartFile.name, { type: 'application/octet-stream' }));
        const note = `From ${from}: ${seed.note}`;
        if (parsed.env.open === 'chart') {
          setPlaceChoice('chart');
          setExportFeedback({ type: 'success', message: note });
        } else {
          setWriteSeed({ score: seed.score, note, nonce: Date.now(), ...seedSong(parsed.env.hub) });
          setPlaceChoice('write');
        }
      } catch (e) {
        placeAfterLoadRef.current = null;
        nextHubRef.current = null;
        showExportError(`Couldn't open what ${from} sent: ${e instanceof Error ? e.message : String(e)}`);
      }
    })();
  }, [loadFile, showExportError, seedSong]);

  // Fetch what the rows need while the sheet is being read, so a row still saves on its own tap
  // (iOS ties a download to the tap). A failure here is silent: the row says it when tapped.
  useEffect(() => {
    if (!shareOpen) return;
    const quiet = () => { /* the row reports it */ };
    if (appMode === 'chord-chart') { loadChartPdfTools().catch(quiet); return; }
    loadPdfTools().catch(quiet);
    if (gpFileBuffer || loadedXmlText) loadScoreIo().catch(quiet);
  }, [shareOpen, appMode, gpFileBuffer, loadedXmlText]);

  const downloadBytes = useCallback((bytes: Uint8Array, type: string, filename: string, done: string) => {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    triggerBlobDownload(new Blob([copy.buffer], { type }), filename);
    showExportSuccess(done);
  }, [showExportSuccess]);

  // ── Save to Band Maverick Pro (blhq:inbox:v1): what is open goes to the family's shared inbox ──
  // If a Band Maverick Pro tab is open the work appears there; otherwise this tab goes there, and it asks which song.
  const saveToHub = useCallback(async () => {
    const stem = getBaseFilename(loadedFilename);
    let song: HubSongMeta;
    let source: HubSource;
    if (appMode === 'chord-chart' && chartDocument) {
      song = songFromChart(chartDocument, stem, transposeKeyDisplay);
      source = { kind: 'chart', chordpro: (await buildChordTexts()).chordpro };
    } else {
      const score = await scoreForExport();
      const fromXml = !gpFileBuffer && Boolean(loadedXmlText);
      song = songFromScore(score, stem, fromXml ? parseTempoFromMusicXml(loadedXmlText) ?? null : undefined);
      source = fromXml ? { kind: 'musicxml', xml: loadedXmlText } : { kind: 'gp', bytes: (await loadScoreIo()).scoreToGpBytes(score) };
    }
    const file = hubArtifact(source, song.title);
    const sent = file.ok ? await sendToHub({ song, artifacts: [file.artifact] }, { source: 'chord-sheet-maker', hub: chartHub ?? undefined }) : file;
    if (!sent.ok) showExportError(sent.reason);
    else if (sent.hubOpen) showExportSuccess('Saved. Switch to your Band Maverick Pro tab to add it to the song.');
    else window.location.assign(sent.url);
  }, [appMode, chartDocument, loadedFilename, loadedXmlText, gpFileBuffer, transposeKeyDisplay, buildChordTexts, scoreForExport,
      chartHub, showExportError, showExportSuccess]);

  const runShare = useCallback(async (id: ShareRowId) => {
    setShareOpen(false);
    try {
      switch (id) {
        case 'pro': await openInPro(); return;
        case 'hub': await saveToHub(); return;
        case 'link': linkInTabTranslator(); return;
        case 'stage': await openStageMode(); return;
        case 'print':
          if (appMode === 'chord-chart') printChordChart();
          else if (appMode === 'notation') printScore();
          else if (appMode === 'alphatab') printAlphaTab();
          else await exportTabPdf();
          return;
        case 'pdf':
          if (appMode === 'chord-chart') await exportChordChartPdf();
          else if (appMode === 'notation') await exportPdf();
          else if (appMode === 'alphatab') await exportAlphaTabPdf();
          else await exportTabPdf();
          return;
        case 'image':
          if (appMode === 'notation') await exportPng();
          else if (appMode === 'alphatab') await exportAlphaTabPng();
          else await exportTabPng();
          return;
        case 'svg':
          if (appMode === 'notation') exportSvg();
          else if (appMode === 'alphatab') exportAlphaTabSvg();
          else exportTabSvg();
          return;
        case 'vectorPdf': await exportVectorPdf(); return;
        case 'diagnostics': downloadDiagnostics(); return;
        case 'musicxml': downloadXml(); return;
        case 'midi': {
          const score = await scoreForExport();
          downloadBytes((await loadScoreIo()).scoreToMidiBytes(score), 'audio/midi', `${baseName || 'score'}.mid`, 'Downloaded MIDI.');
          return;
        }
        case 'gp': {
          const score = await scoreForExport();
          downloadBytes((await loadScoreIo()).scoreToGpBytes(score), 'application/octet-stream', `${baseName || 'score'}.gp`, 'Downloaded Guitar Pro file.');
          return;
        }
        case 'alphatex': {
          const score = await scoreForExport();
          const text = (await loadScoreIo()).scoreToAlphaTex(score);
          triggerBlobDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), `${baseName || 'score'}.alphatex`);
          showExportSuccess('Downloaded AlphaTex.');
          return;
        }
        case 'copy':
        case 'chordpro':
        case 'csmpn': {
          const texts = await buildChordTexts();
          const text = id === 'csmpn' ? texts.csmpn : texts.chordpro;
          if (!text.trim()) { showExportError('No chords found to export.'); return; }
          if (id === 'copy') { await copyChordPro(text); return; }
          const filename = id === 'csmpn' ? `${baseName || 'chart'}.csmpn.txt` : deriveProFilename(loadedFilename);
          triggerBlobDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), filename);
          showExportSuccess(texts.warnings.length
            ? `Downloaded ${filename} — ${texts.warnings.length} note${texts.warnings.length === 1 ? '' : 's'}: ${texts.warnings[0]}`
            : `Downloaded ${filename}.`);
          return;
        }
      }
    } catch (error) {
      showExportError(`Share failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [appMode, openInPro, saveToHub, linkInTabTranslator, openStageMode, printChordChart, printScore, printAlphaTab, exportTabPdf,
      exportChordChartPdf, exportPdf, exportAlphaTabPdf, exportPng, exportAlphaTabPng, exportTabPng, exportSvg,
      exportAlphaTabSvg, exportTabSvg, exportVectorPdf, downloadDiagnostics, downloadXml, scoreForExport, downloadBytes,
      baseName, buildChordTexts, copyChordPro, loadedFilename, showExportError, showExportSuccess]);

  // ── Playback (AlphaTab's own synth; switched on at the first ▶) ──
  const formatClock = (ms: number) => {
    const t = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };
  // iOS: Safari's default audio session is muted by the ring/silent switch. Every output player in the
  // family claims "playback" while it sounds and gives the previous type back afterwards.
  // shell/audioSession.ts counts claims, so the chart's player and Write's can overlap.
  const audioSessionHeldRef = useRef(false);
  const claimAudioSession = useCallback(() => {
    if (audioSessionHeldRef.current) return;
    audioSessionHeldRef.current = true;
    claimPlayback();
  }, []);
  const releaseAudioSession = useCallback(() => {
    if (!audioSessionHeldRef.current) return;
    audioSessionHeldRef.current = false;
    releasePlayback();
  }, []);
  const onAlphaTabApiReady = useCallback((api: alphaTabNS.AlphaTabApi) => {
    alphaTabApiRef.current = api;
    if (!api.settings.player.enablePlayer) return;
    const onReady = () => {
      if (pendingPlayRef.current) { pendingPlayRef.current = false; api.play(); }
      else setPlayerState('stopped');
    };
    api.playerReady.on(onReady);
    // The sound font can finish loading before the first render does.
    if (api.isReadyForPlayback) onReady();
    api.playerStateChanged.on((e) => {
      setPlayerState((e as { state: number }).state === 1 ? 'playing' : 'paused');
    });
    api.playerFinished.on(() => { setPlayerState('stopped'); releaseAudioSession(); });
    api.playerPositionChanged.on((e) => {
      const ev = e as { currentTime: number; endTime: number };
      setPlayerTime(`${formatClock(ev.currentTime)} / ${formatClock(ev.endTime)}`);
    });
  }, [releaseAudioSession]);
  const togglePlay = useCallback(() => {
    claimAudioSession();
    const api = alphaTabApiRef.current;
    if (!alphaTabSettings.enablePlayer || !api || !api.settings.player.enablePlayer) {
      pendingPlayRef.current = true;
      setPlayerState('loading');
      setAlphaTabSettings((s) => ({ ...s, enablePlayer: true }));
      return;
    }
    api.playPause();
  }, [alphaTabSettings.enablePlayer, claimAudioSession]);
  const stopPlay = useCallback(() => {
    alphaTabApiRef.current?.stop();
    setPlayerState('stopped');
    setPlayerTime('');
    releaseAudioSession();
  }, [releaseAudioSession]);
  useEffect(() => {
    if (appMode !== 'alphatab') { alphaTabApiRef.current?.stop?.(); setPlayerState('stopped'); setPlayerTime(''); releaseAudioSession(); }
  }, [appMode, releaseAudioSession]);
  useEffect(() => { alphaTabApiRef.current = null; setPlayerState('stopped'); setPlayerTime(''); releaseAudioSession(); }, [loadedFilename, releaseAudioSession]);

  // ─── Render ───────────────────────────────────────────────────────────────

  const viewTabs: { id: 'notation' | 'tablature' | 'alphatab'; label: string }[] = [
    { id: 'notation', label: 'Notation' },
    { id: 'tablature', label: 'Tab' },
    { id: 'alphatab', label: 'Notation + tab' },
  ];
  const showViewTabs = !gpFileBuffer && (appMode === 'notation' || appMode === 'tablature' || appMode === 'alphatab');
  const chartTitle = chartDocument?.title || getBaseFilename(loadedFilename) || 'Untitled';

  return (
    <div className={`app-shell app-shell--places place-${place}`}>
      <PlacesNav
        current={place}
        chartReady={appMode !== 'empty'}
        onGo={setPlaceChoice}
      />

      <div className="app-main">
        {/* ── Open ── */}
        {(place === 'open' || place === 'library') && <Masthead />}
        {place === 'open' && (
          <section className="open-place" aria-labelledby="open-title">
            <h1 id="open-title" className="open-place__title">Open a score or a chart</h1>
            {renderError && <div className="error-banner" role="alert">{renderError}</div>}
            {scanOffer && (
              <button type="button" className="btn-primary open-place__scan-offer" disabled={scanSending} onClick={() => void readPageInScan(scanOffer)}>
                {scanSending ? 'Sending…' : `Read ${scanOffer.name} in Scan →`}
              </button>
            )}
            <label
              className={`open-drop ${isDragging ? 'dragging' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={onDrop}
            >
              <Icon name="open" size={36} />
              <span className="open-drop__title">Choose a file or drop it here</span>
              <span className="open-drop__hint">Guitar Pro, Power Tab, MIDI, MusicXML, ChordPro, a chord chart, or a recording (MP3, WAV, M4A). The type is read from the file itself.</span>
              <input type="file" accept={FILE_INPUT_ACCEPT} onChange={onFileInput} />
            </label>
            <label className="btn-quiet open-place__scan">
              {scanSending ? 'Sending the page…' : 'Read chords from a photo or a scanned page →'}
              <input type="file" onChange={onScanFileInput} disabled={scanSending} />
            </label>
            <p className="open-place__scan-hint">Opens in Tab Translator Pro's Scan, which reads the chord symbols on this device, then sends the chart on.</p>
            {appMode !== 'empty' && (
              <button type="button" className="btn-quiet open-place__back" onClick={() => setPlaceChoice('chart')}>
                Back to {chartTitle}
              </button>
            )}
            <details className="open-place__more">
              <summary>How it works</summary>
              <dl className="format-list">
                <dt>Opens</dt>
                <dd>
                  <ul>
                    <li>Guitar Pro 3–8, GPX</li>
                    <li>Power Tab</li>
                    <li>MusicXML, MXL</li>
                    <li>MIDI, read as tab</li>
                    <li>ChordPro (.cho, .pro, .crd)</li>
                    <li>Ultimate Guitar text</li>
                    <li>Chords over words</li>
                    <li>Digital tab PDFs</li>
                  </ul>
                </dd>
                <dt>Listens</dt>
                <dd>A recording of one instrument (MP3, WAV, M4A) becomes tab or chords in Write, on this device.</dd>
                <dt>Sends</dt>
                <dd>A fake book to Chord Sheet Maker Pro, or a Guitar Pro, MIDI, MusicXML or ChordPro file.</dd>
              </dl>
            </details>
            <details className="open-place__more">
              <summary>Advanced: full notation from a scan</summary>
              <div className="panel-section">
                <OmrImportPanel
                  accept={OMR_FILE_INPUT_ACCEPT}
                  file={omrFile}
                  mode={omrMode}
                  isSubmitting={omrSubmissionInFlight}
                  validationMessage={omrValidationMessage}
                  uiError={omrUiError}
                  jobId={omrJobId}
                  jobStatus={omrJobStatus}
                  progressMessage={omrProgressMessage}
                  summary={omrSummary}
                  logs={omrLogs}
                  artifacts={omrArtifacts}
                  failure={omrFailure}
                  onModeChange={setOmrMode}
                  onFileInput={onOmrFileInput}
                  onDrop={onOmrDrop}
                  onSubmit={() => void submitOmrJob()}
                  resolveUrl={resolveOmrUrl}
                  onCopySummary={async () => {
                    if (!omrSummary) return;
                    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                      await navigator.clipboard.writeText(JSON.stringify(omrSummary, null, 2));
                      showExportSuccess('Copied OMR summary JSON.');
                      return;
                    }
                    showExportError('Clipboard not supported in this browser.');
                  }}
                  hasInlineMusicXml={Boolean(omrInlineMusicXml)}
                  onDownloadInlineMusicXml={() => {
                    if (!omrInlineMusicXml) {
                      showExportError('No inline MusicXML found to download.');
                      return;
                    }
                    triggerBlobDownload(new Blob([omrInlineMusicXml], { type: 'application/xml;charset=utf-8' }), `${getBaseFilename(loadedFilename)}.omr.musicxml`);
                    showExportSuccess('Downloaded OMR-generated MusicXML.');
                  }}
                />
              </div>
            </details>
          </section>
        )}

        {/* ── Chart (kept mounted on Open so the score isn't redrawn) ── */}
        <div className="chart-place" hidden={place !== 'chart'}>
          {playSet && setInfo && (
            <nav className="set-bar" aria-label={`Setlist ${setInfo.name}`}>
              <span className="set-bar__name">{setInfo.name} · {playSet.index + 1} of {setInfo.count}</span>
              <button type="button" className="btn-quiet" disabled={playSet.index === 0}
                onClick={() => void playSetAt(playSet.setlistId, playSet.index - 1)}><Icon name="left" size={16} /> Previous</button>
              <button type="button" className="btn-quiet" disabled={playSet.index >= setInfo.count - 1}
                onClick={() => void playSetAt(playSet.setlistId, playSet.index + 1)}>Next <Icon name="right" size={16} /></button>
              <button type="button" className="icon-btn" aria-label="End the set" onClick={() => setPlaySet(null)}><Icon name="close" size={16} /></button>
            </nav>
          )}
          <header className="top-bar" role="toolbar" aria-label="Chart">
            <div className="top-bar__start">
              <div className="chart-heading">
                <span className="chart-heading__title" title={loadedFilename}>{chartTitle}</span>
                <span className="chart-heading__meta">
                  {appMode === 'chord-chart' ? `Chord chart · ${detectedFormatLabel}` : gpFileBuffer ? (detectedFormatLabel.startsWith('MIDI') ? detectedFormatLabel : `Guitar Pro ${gpVersion}`) : isMxl ? 'MusicXML (MXL)' : 'MusicXML'}
                  {transposeKeyDisplay ? ` · ${transposeKeyDisplay}` : ''}
                </span>
              </div>

              {showViewTabs && (
                <div className="view-controls" role="tablist" aria-label="View">
                  {viewTabs.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      role="tab"
                      aria-selected={appMode === v.id}
                      className={`btn-view${appMode === v.id ? ' btn-view--active' : ''}`}
                      onClick={() => setAppMode(v.id)}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
              )}
              {gpFileBuffer && appMode === 'alphatab' && gpChordProText && (
                <button type="button" className="btn-quiet" onClick={loadGpAsChordChart}>Chords only</button>
              )}

              {(appMode === 'notation' || appMode === 'alphatab') && (
                <div className="zoom-controls">
                  <button type="button" className="icon-btn" aria-label="Zoom out"
                    onClick={() => (appMode === 'notation' ? adjustZoom(-0.1) : adjustAlphaTabZoom(-0.1))}>
                    <Icon name="zoomOut" />
                  </button>
                  <button type="button" className="icon-btn" aria-label="Zoom in"
                    onClick={() => (appMode === 'notation' ? adjustZoom(0.1) : adjustAlphaTabZoom(0.1))}>
                    <Icon name="zoomIn" />
                  </button>
                  {appMode === 'notation' && <button type="button" className="btn-quiet" onClick={fitWidth}>Fit</button>}
                  {appMode === 'alphatab' && (
                    <button type="button" className="icon-btn" aria-label={alphaTabFullscreen ? 'Exit full screen' : 'Full screen'}
                      aria-pressed={alphaTabFullscreen} onClick={() => setAlphaTabFullscreen((f) => !f)}>
                      <Icon name="expand" />
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="top-bar__end">
              {appMode === 'alphatab' && (
                <div className="transport" aria-label="Playback">
                  <button type="button" className="transport__btn"
                    aria-label={playerState === 'playing' ? 'Pause' : 'Play'}
                    onClick={togglePlay} disabled={playerState === 'loading'}>
                    <Icon name={playerState === 'playing' ? 'pause' : 'play'} />
                  </button>
                  <button type="button" className="transport__btn" aria-label="Stop" onClick={stopPlay}
                    disabled={playerState === 'stopped' || playerState === 'loading'}>
                    <Icon name="stop" />
                  </button>
                  <span className="transport__time" aria-live="off">
                    {playerState === 'loading' ? 'Loading sounds…' : playerTime || '0:00'}
                  </span>
                </div>
              )}

              {appMode !== 'empty' && (
                <div className="transpose-row transpose-row--topbar">
                  <span className="transpose-label">Transpose</span>
                  <button type="button" className="btn-sm" aria-label="Transpose down" onClick={() => adjustTranspose(-1)} disabled={transposeSemitones <= -12}>−</button>
                  <span className="transpose-value">
                    {displayTranspose > 0 ? `+${displayTranspose}` : displayTranspose}
                  </span>
                  <button type="button" className="btn-sm" aria-label="Transpose up" onClick={() => adjustTranspose(1)} disabled={transposeSemitones >= 12}>+</button>
                  {transposeSemitones !== 0 && (
                    <button type="button" className="icon-btn" aria-label="Reset transpose" onClick={() => setTransposeSemitones(0)}>
                      <Icon name="reset" size={18} />
                    </button>
                  )}
                </div>
              )}

              {canEditScore && (
                <button type="button" className="btn-quiet btn-edit" onClick={() => void editChart()}>
                  <Icon name="write" size={18} />
                  Edit
                </button>
              )}
              <button type="button" className="icon-btn icon-btn--outline" aria-label="Practice audio" title="Practice audio"
                aria-pressed={practiceOpen} onClick={() => setPracticeOpen((o) => !o)}>
                <Icon name="listen" />
              </button>
              <button type="button" className="icon-btn icon-btn--outline" aria-label="Chart settings" onClick={() => setSettingsOpen(true)}>
                <Icon name="settings" />
              </button>
              <button type="button" className="icon-btn" aria-label="Close this file" onClick={clearAll}>
                <Icon name="close" />
              </button>
              <button type="button" className="btn-primary btn-share" onClick={() => setShareOpen(true)}>
                <Icon name="share" size={18} />
                Share
              </button>
            </div>
          </header>

          {/* Mounted while hidden: folding it away to see the score doesn't stop the recording. */}
          <PracticeAudioPanel open={practiceOpen} onScreen={place === 'chart'} />

          {/* ── Error banners ── */}
          {loadedXmlText && diagnostics && !diagnostics.isValidXml && (
            <div className="error-banner">XML parse error: {diagnostics.parseError ?? 'Invalid XML'}</div>
          )}
          {renderError && <div className="error-banner">{renderError}</div>}
          {transposeWarnings.length > 0 && (
            <div className="warning-block">
              <strong>Transpose warnings:</strong>
              <ul>
                {transposeWarnings.map((warning, index) => <li key={`transpose-warning-${index}`}>{warning}</li>)}
              </ul>
            </div>
          )}
          {pdfBlobUrl && (
            <div className="pdf-ready-box">
              <p className="pdf-ready-title">PDF ready</p>
              <div className="pdf-ready-actions">
                <a href={pdfBlobUrl} target="_blank" rel="noopener noreferrer" className="open-pdf-link">Open PDF</a>
                <a href={pdfBlobUrl} download={pdfFilename}>Download PDF</a>
                {canSharePdf && <button type="button" onClick={() => void sharePdf()}>Share PDF</button>}
                <button type="button" onClick={clearPdfOutput}>Dismiss</button>
              </div>
            </div>
          )}

          {/* ── Content area ── */}
          <main className="content-grid content-grid--full">
            {appMode === 'chord-chart' ? (
              <section
                ref={chartRef}
                className={`chord-chart-viewport ${isDragging ? 'dragging' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={onDrop}
              >
                {chartDocument && (
                  <ChordChart document={chartDocument} transposeSteps={transposeSemitones} enharmonicPreference={transposeEnharmonic} twoColumn={chartTwoColumn} fontSize={chartFontSize} />
                )}
              </section>
            ) : appMode === 'tablature' ? (
              <section
                className={`score-viewport ${isDragging ? 'dragging' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={onDrop}
              >
                {tabRenderError && (
                  <div className="error-banner">Tab render error: {tabRenderError}</div>
                )}
                {tabScoreData && (
                  <LazyView what="the tab view">
                    <VexFlowTabRenderer
                      scoreData={tabScoreData}
                      tuning={tabTuning}
                      fontSize={tabFontSize}
                      measuresPerRow={tabMeasuresPerRow}
                      onRenderError={(e) => setTabRenderError(e)}
                    />
                  </LazyView>
                )}
              </section>
            ) : appMode === 'alphatab' ? (
              <section
                className={`score-viewport alphatab-viewport${alphaTabFullscreen ? ' alphatab-viewport--fullscreen' : ''} ${isDragging ? 'dragging' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={onDrop}
              >
                {alphaTabFullscreen && (
                  <button
                    type="button"
                    className="alphatab-fullscreen-close icon-btn"
                    onClick={() => setAlphaTabFullscreen(false)}
                    aria-label="Exit full screen"
                  >
                    <Icon name="close" />
                  </button>
                )}
                {alphaTabRenderError && (
                  <div className="error-banner">AlphaTab error: {alphaTabRenderError}</div>
                )}
                {(loadedXmlText || gpFileBuffer) && (
                  <LazyView what="the score view">
                    <AlphaTabRenderer
                      key={gpFileBuffer ? `gp-${loadedFilename}` : `at-${loadedXmlText.slice(0, 40)}`}
                      xmlText={gpFileBuffer ? undefined : loadedXmlText}
                      fileBytes={gpFileBytes}
                      uiSettings={alphaTabSettings}
                      onApiReady={onAlphaTabApiReady}
                      onScoreLoaded={gpFileBuffer ? handleGpScoreLoaded : undefined}
                      onError={setAlphaTabRenderError}
                    />
                  </LazyView>
                )}
              </section>
            ) : (
              <section
                className={`score-viewport ${isDragging ? 'dragging' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={onDrop}
              >
                <div ref={containerRef} className="score-container" />
              </section>
            )}
          </main>
        </div>

        {/* ── Write ── */}
        {place === 'write' && (
          <LazyView what="Write">
            <WritePlace
              active={place === 'write'}
              seed={writeSeed}
              canEditChart={canEditScore}
              onEditChart={() => void editChart()}
              onDone={(score, id) => void writeDone(score, id)}
              onSeedUsed={() => setWriteSeed(null)}
              onWork={onWriteWork}
            />
          </LazyView>
        )}

        {/* ── Library (W4) ── */}
        {place === 'library' && (
          <LibraryPlace
            store={library}
            openSongId={openSongId}
            onOpenWrite={openSongInWrite}
            onOpenChart={(id) => { setPlaySet(null); void openSongInChart(id); }}
            onPlaySet={(id) => void playSetAt(id, 0)}
          />
        )}

        {exportFeedback && (
          <p role="status" className={`status-line export-feedback ${exportFeedback.type}`}>{exportFeedback.message}</p>
        )}
      </div>

      <ShareSheet
        open={shareOpen}
        title={`Share “${chartTitle}”`}
        groups={shareGroups}
        onClose={() => setShareOpen(false)}
        onRow={(id) => void runShare(id)}
      />

      <MidiImportSheet plan={midiPick?.plan ?? null} onCancel={() => setMidiPick(null)} onOpen={(c) => { void openMidi(c); }} />
      <AudioImportSheet pick={audioPick} onCancel={() => setAudioPick(null)} onOpen={openAudio} />
      <Sheet open={settingsOpen} title="Chart settings" placement="side" onClose={() => setSettingsOpen(false)}>
        {settingsGroups.map((g) => {
          let body: React.ReactNode = null;
          if (g.id === 'layout' && appMode === 'chord-chart') {
            body = (
              <>
                <label className="setting-row">
                  <span>Two columns</span>
                  <input type="checkbox" checked={chartTwoColumn} onChange={(e) => setChartTwoColumn(e.target.checked)} />
                </label>
                <label className="setting-row">
                  <span>Size · {chartFontSize}%</span>
                  <input type="range" min={70} max={140} step={5} value={chartFontSize}
                    onChange={(e) => setChartFontSize(Number(e.target.value))} />
                </label>
              </>
            );
          } else if (g.id === 'layout' && appMode === 'tablature') {
            body = (
              <>
                <label className="setting-row">
                  <span>Size · {tabFontSize}px</span>
                  <input type="range" min={8} max={20} value={tabFontSize} onChange={(e) => setTabFontSize(Number(e.target.value))} />
                </label>
                <label className="setting-row">
                  <span>Bars per line · {tabMeasuresPerRow}</span>
                  <input type="range" min={1} max={8} value={tabMeasuresPerRow} onChange={(e) => setTabMeasuresPerRow(Number(e.target.value))} />
                </label>
              </>
            );
          } else if (g.id === 'layout' && appMode === 'alphatab' && (loadedXmlText || gpFileBuffer)) {
            body = (
              <AlphaTabControls
                settings={alphaTabSettings}
                parts={gpFileBuffer ? gpTracks.map((name, i) => ({ id: String(i), name })) : (tabScoreData?.parts ?? [])}
                onSettingsChange={setAlphaTabSettings}
              />
            );
          } else if (g.id === 'instrument' && tabScoreData) {
            body = (
              <>
                <label className="setting-row">
                  <span>Tuning</span>
                  <select value={tabTuningPreset} onChange={(e) => {
                    const preset = e.target.value;
                    setTabTuningPreset(preset);
                    const strings = TUNING_PRESETS[preset];
                    if (strings) setTabTuning(strings);
                  }}>
                    {Object.keys(TUNING_PRESETS).map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </label>
                <div className="setting-stack">
                  <span className="setting-label">Strings, high to low</span>
                  <div className="tab-tuning-grid">
                    {tabTuning.map((note, i) => (
                      <input key={i} type="text" className="tab-tuning-input" value={note} aria-label={`String ${i + 1}`}
                        onChange={(e) => {
                          const next = [...tabTuning];
                          next[i] = e.target.value;
                          setTabTuning(next);
                          setTabTuningPreset('Custom');
                        }} />
                    ))}
                  </div>
                </div>
                {tabScoreData.parts.length > 1 && (
                  <label className="setting-row">
                    <span>Part</span>
                    <select value={tabPartIndex} onChange={(e) => setTabPartIndex(Number(e.target.value))}>
                      {tabScoreData.parts.map((p, i) => <option key={p.id} value={i}>{p.name}</option>)}
                    </select>
                  </label>
                )}
              </>
            );
          } else if (g.id === 'print') {
            body = (
              <label className="setting-row">
                <span>Page size</span>
                <select value={pdfPageSize} onChange={(e) => setPdfPageSize(e.target.value as PdfPageSize)}>
                  <option value="letter">Letter</option>
                  <option value="a4">A4</option>
                </select>
              </label>
            );
          } else if (g.id === 'text') {
            body = (
              <>
                <label className="setting-row">
                  <span>Bars per line</span>
                  <input type="number" min={1} max={16} value={chordProUi.barsPerLine}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setChordProUi((p) => ({ ...p, barsPerLine: Number.isFinite(v) ? Math.max(1, Math.min(16, v)) : p.barsPerLine }));
                    }} />
                </label>
                <label className="setting-row">
                  <span>Layout</span>
                  <select value={chordProUi.mode} onChange={(e) => setChordProUi((p) => ({ ...p, mode: e.target.value as ChordProModeUi }))}>
                    <option value="auto">Auto</option>
                    <option value="lyrics-inline">Chords in the lyrics</option>
                    <option value="grid-only">Chord grid</option>
                    <option value="fakebook">Fake book</option>
                  </select>
                </label>
                <label className="setting-row">
                  <span>Chord brackets</span>
                  <select value={chordProUi.chordBracketStyle} onChange={(e) => setChordProUi((p) => ({ ...p, chordBracketStyle: e.target.value as ChordProBracketUi }))}>
                    <option value="separate">[C] [G] separate</option>
                    <option value="combined">[C G] combined</option>
                  </select>
                </label>
                {appMode !== 'chord-chart' && (
                  <label className="setting-row">
                    <span>Repeats</span>
                    <select value={chordProUi.repeatStrategy} onChange={(e) => setChordProUi((p) => ({ ...p, repeatStrategy: e.target.value as ChordProRepeatUi }))}>
                      <option value="none">As written</option>
                      <option value="simple-unroll">Write them out</option>
                    </select>
                  </label>
                )}
                {appMode !== 'chord-chart' && (
                  <label className="setting-row">
                    <span>Jazz symbols (Δ7 ø7 °7)</span>
                    <input type="checkbox" checked={chordProUi.jazzSymbols}
                      onChange={(e) => setChordProUi((p) => ({ ...p, jazzSymbols: e.target.checked }))} />
                  </label>
                )}
                <p className="setting-hint">Sharps and flats follow the Transpose spelling in the toolbar.</p>
              </>
            );
          }
          if (!body) return null;
          return g.folded ? (
            <details key={g.id} className="settings-group">
              <summary className="settings-group__title">{g.title}</summary>
              {body}
            </details>
          ) : (
            <section key={g.id} className="settings-group" aria-label={g.title}>
              <h3 className="settings-group__title">{g.title}</h3>
              {body}
            </section>
          );
        })}
        {appMode !== 'empty' && (
          <label className="setting-row settings-spelling">
            <span>Sharps and flats</span>
            <select value={transposeEnharmonic} onChange={(e) => setTransposeEnharmonic(e.target.value as EnharmonicPreference)} aria-label="Sharps and flats">
              <option value="auto">Bb C# Eb F# Ab (family)</option>
              <option value="flats">Flats</option>
              <option value="sharps">Sharps</option>
            </select>
          </label>
        )}

        <details className="settings-group">
          <summary className="settings-group__title">About this file</summary>
          {appMode === 'chord-chart' && chartDocument && (
            <>
              <ul className="details-list">
                <li><strong>File:</strong> {loadedFilename}</li>
                <li><strong>Format:</strong> {detectedFormatLabel}</li>
                {chartDocument.title && <li><strong>Title:</strong> {chartDocument.title}</li>}
                {chartDocument.artist && <li><strong>Artist:</strong> {chartDocument.artist}</li>}
                {chartDocument.key && <li><strong>Key:</strong> {chartDocument.key}</li>}
                {chartDocument.capo && <li><strong>Capo:</strong> {chartDocument.capo}</li>}
                <li><strong>Sections:</strong> {chartDocument.sections.length}</li>
              </ul>
              {songModel && <SongAnalyticsPanel model={songModel} />}
            </>
          )}
          {loadedXmlText && !gpFileBuffer && diagnostics && (
            <ul className="details-list">
              <li><strong>File:</strong> {loadedFilename || 'n/a'}</li>
              <li><strong>Version:</strong> {diagnostics.version}</li>
              <li><strong>Parts:</strong> {diagnostics.parts}</li>
              <li><strong>Measures:</strong> {diagnostics.measures}</li>
              <li><strong>Notes:</strong> {diagnostics.notes}</li>
              <li><strong>Chord symbols:</strong> {diagnostics.harmonies}</li>
              <li><strong>Source:</strong> {isMxl ? 'MXL archive' : 'XML text'}</li>
            </ul>
          )}
          {xmlWarnings.length > 0 && !gpFileBuffer && (
            <div className="warning-block"><ul>{xmlWarnings.map((w) => <li key={w}>{w}</li>)}</ul></div>
          )}
          {appMode === 'tablature' && tabScoreData && tabScoreData.warnings.length > 0 && (
            <div className="warning-block"><ul>{tabScoreData.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>
          )}
          {gpFileBuffer && (
            <>
              <ul className="details-list">
                <li><strong>File:</strong> {loadedFilename}</li>
                <li><strong>Guitar Pro version:</strong> {gpVersion}</li>
                <li><strong>Tracks:</strong> {gpTracks.join(', ')}</li>
              </ul>
              {gpChordProWarnings.map((w, i) => <p key={i} className="warning-block">{w}</p>)}
              {gpChordProText && (
                <textarea className="chordpro-output" readOnly value={gpChordProText} rows={8} aria-label="Chords found in the file" />
              )}
            </>
          )}
          {appMode === 'alphatab' && (
            <FretboardPositionsPanel
              notePositions={alphaTabNotePositions}
              stringCount={
                gpFileBuffer
                  ? (alphaTabNotePositions[0]?.positions.length
                      ? Math.max(...alphaTabNotePositions.flatMap(n => n.positions.map(p => p.str)))
                      : 6)
                  : tabTuning.length
              }
            />
          )}
        </details>
      </Sheet>

      {stageLyricsSource && (
        <LazyView what="Stage Mode" toast>
          <StageModeModal
            open={stageModeOpen}
            onClose={() => setStageModeOpen(false)}
            sourceText={stageLyricsSource.text}
            sourceFormat={stageLyricsSource.format}
            transposeSteps={transposeSemitones}
            enharmonicPreference={transposeEnharmonic}
            baseFilename={baseName}
            defaultPageSize={pdfPageSize === 'a4' ? 'a4' : 'letter'}
            onFeedback={(type, message) => setExportFeedback({ type, message })}
          />
        </LazyView>
      )}
    </div>
  );
}
