// bandNotes.ts — a band's written arrangement notes, read as music.
//
// Band Maverick Pro keeps notes as prose, by topic ("Intro / Cue", "Drums", …). A Road Map is the song in played
// order. This reads the one into the other: which section each idea belongs to, and the form itself where the notes
// spell it out. Both apps run this same file, on the notes as they are now, so there is no copy to go stale.
//
// Rules this file keeps:
// - Pure: no DOM, no storage, nothing thrown at a caller.
// - The words are the owner's. An idea is placed whole or not at all; one whose section can't be told, or isn't in
//   the form, is listed for the whole song. Nothing is dropped except an exact repeat, or a length the form already shows.
// - A bar count nobody wrote is null, and chords worked out from a phrase like "12-bar blues" are marked `guess`.
//
// Vendored like familyContract.ts (vendor/band-notes.js, after family-contract.js): change it here, regenerate, copy.

import { csmpnHeader, type NoteField, type NoteFields } from './familyContract';

export type SectionKind =
  | 'PRE_CHORUS' | 'POST_CHORUS' | 'CHORUS' | 'VERSE' | 'BRIDGE' | 'SOLO_INSTRUMENTAL' | 'BREAKDOWN' | 'INTRO' | 'OUTRO';

/** One thing the band agreed. `nth` = which verse or solo; without it, every one. `at` = the song's first or last section. */
export interface NoteIdea {
  field: NoteField;
  /** Who it is for, when the notes say: "Drums", "Bass" … */
  label?: string;
  /** The heading it stood under, when that isn't a section of the song. */
  under?: string;
  text: string;
  kind?: SectionKind;
  nth?: number | 'last';
  at?: 'start' | 'end';
  bar?: number;
}

export interface NotedSection { name: string; bars: number | null; chords?: string[]; guess?: boolean }
export interface NotedForm { sections: NotedSection[]; /** The song of a medley it describes, when only one. */ of?: string }

export interface BandNotesRead {
  ideas: NoteIdea[];
  form: NotedForm | null;
  bpm: number | null;
  /** The key the notes name: a root, "m" only when they say minor. */
  key: string | null;
  /** They ask for a straight feel. */
  straight: boolean;
}

// ─── Words for sections ──────────────────────────────────────────────────────

// Order matters: "pre-chorus" before "chorus".
const KINDS: [SectionKind, RegExp][] = [
  ['PRE_CHORUS', /\bpre[\s-]*(?:chorus|hook)(?:es)?\b/i],
  ['POST_CHORUS', /\bpost[\s-]*(?:chorus|hook)(?:es)?\b/i],
  ['CHORUS', /\b(?:chorus(?:es)?|refrain)\b/i],
  ['VERSE', /\bverses?\b/i],
  ['BRIDGE', /\bbridge\b|\bmiddle\s*(?:8|eight)\b/i],
  ['SOLO_INSTRUMENTAL', /\bsolos?\b|\binterlude\b/i],
  ['BREAKDOWN', /\bbreak[\s-]*down\b/i],
  ['INTRO', /\bintro\b/i],
  ['OUTRO', /\boutro\b/i],
];
// Words that name a section only when they ARE the name ("Vamp", "Tag"), not when prose uses them.
const NAME_ONLY: [SectionKind, RegExp][] = [
  ['CHORUS', /\bhook\b/i],
  ['OUTRO', /\b(?:coda|ending|tag|vamp out)\b/i],
  ['SOLO_INSTRUMENTAL', /\b(?:instrumental|jam|vamp)\b/i],
  ['BREAKDOWN', /\bbreak\b/i],
];
const ORDINALS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, twelve: 12, sixteen: 16 };

/** The kind of section a NAME says ("Verse 2", "Guitar Solo"), or null. */
export function sectionKind(name: string): SectionKind | null {
  const plain = name.replace(/\([^)]*\)/g, ' ');
  const hit = [...KINDS, ...NAME_ONLY].find(([, re]) => re.test(plain));
  return hit ? hit[0] : null;
}

type Where = Pick<NoteIdea, 'kind' | 'nth' | 'at'>;

/** Every section a sentence mentions, in reading order, with "third", "last" or "2" beside it. */
function mentions(text: string): { kind: SectionKind; nth?: number | 'last'; index: number }[] {
  const out: { kind: SectionKind; nth?: number | 'last'; index: number }[] = [];
  let rest = text;
  for (const [kind, re] of KINDS) {
    const all = new RegExp(re.source, 'gi');
    for (let m = all.exec(rest); m; m = all.exec(rest)) {
      const before = /(\w+)\s+(?:\w+\s+)?$/.exec(text.slice(0, m.index));
      const words = before ? text.slice(before.index, m.index).trim().toLowerCase().split(/\s+/) : [];
      const after = /^\s*(\d)\b(?!\s*(?:x|times|bars?))/i.exec(text.slice(m.index + m[0].length));
      const word = words.map((w) => (w === 'last' || w === 'final' ? 'last' as const : ORDINALS[w] || Number((/^(\d)(?:st|nd|rd|th)$/.exec(w) || [])[1]) || 0)).find(Boolean);
      const nth = word || (after ? Number(after[1]) : undefined);
      out.push(nth ? { kind, nth, index: m.index } : { kind, index: m.index });
      // "pre-chorus" must not be read again as "chorus"
      rest = rest.slice(0, m.index) + ' '.repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/** "VERSE 2" is the second, "LAST CHORUS" the last. "VERSES 1-3" is no single one. */
const headingNth = (text: string, kind: SectionKind): number | 'last' | undefined =>
  /\d\s*(?:-|\u2013|&|,|\/|and|to)\s*\d/i.test(text) ? undefined : (mentions(text).find((m) => m.kind === kind) || {}).nth;

const OPENS = /\bcold\b[^.]*\b(?:open|start)\b|\bcount[\s-]?(?:in|off)\b|\blead[\s-]?in\b|\bkicks? off\b/i;
const CLOSES = /\b(?:final|last)\s+(?:\w+\s+)?bars?\b|^ends?\b|^ending\b/i;

/** Where one sentence belongs. null = it doesn't say. */
function whereOf(text: string): Where | null {
  const all = mentions(text);
  const exact = all.find((m) => m.nth);
  if (exact) return { kind: exact.kind, nth: exact.nth };
  if (CLOSES.test(text)) return { at: 'end' };
  const kinds = [...new Set(all.map((m) => m.kind))];
  // "through verse and chorus changes" speaks of the whole song, not of one section
  if (kinds.length === 1) return kinds[0] === 'INTRO' ? { at: 'start' } : kinds[0] === 'OUTRO' ? { at: 'end' } : { kind: kinds[0] };
  if (!kinds.length && OPENS.test(text)) return { at: 'start' };
  return kinds.length ? {} : null;
}

// ─── Text ────────────────────────────────────────────────────────────────────

/** Plain characters: roman-numeral and superscript code points, accidentals and odd spaces as you would type them. */
function plain(text: string): string {
  return text.replace(/\u0000/g, '').normalize('NFKC').replace(/\u266d/g, 'b').replace(/\u266f/g, '#').replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"').replace(/\*\*/g, '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ');
}

/** Lines → one per bullet; `bullet` = it was one. */
function linesOf(text: string): { text: string; bullet: boolean }[] {
  const out: { text: string; bullet: boolean }[] = [];
  for (const raw of plain(text).replace(/ [*\u2022] (?=\S)/g, '\n\u2022 ').split('\n')) {
    // "3. Hook: …", and "3 Hook: …" as dictation writes it
    const m = /^\s*(?:[-*\u2022\u00b7]|\d{1,2}[.)]|\d(?=\s+[^:.]{3,30}:\s))\s+(.*)$/.exec(raw);
    const t = (m ? m[1] : raw).trim();
    if (t) out.push({ text: t, bullet: !!m });
  }
  return out;
}

/** Sentence ends: . ! ? and a capital after it. Not "vs." or an ellipsis inside a lyric. */
function sentences(text: string): string[] {
  const out: string[] = [];
  const re = /([.!?]["')]?)\s+(?=[A-Z["(])/g;
  let from = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (text[m.index - 1] === '.' || /\b(?:vs|st|mr|ms|dr)$/i.test(text.slice(from, m.index))) continue;
    out.push(text.slice(from, m.index + m[1].length).trim());
    from = re.lastIndex;
  }
  out.push(text.slice(from).trim());
  return out.filter(Boolean);
}

const LABEL = /^(drums?|bass|keys|keyboards?|organ|piano|guitar\s*2|horns?|vocals?|ending cue)\s*:\s*(?=\S)/i;
const FIELD_LABEL: Partial<Record<NoteField, string>> = { drums: 'Drums', keys: 'Keys', bass: 'Bass', guitar2: 'Guitar 2' };
/** The set list writes these on whichever song opens or closes a set; they say nothing about the song. */
const SET_TAGS = /\[(?:OPENER|CLOSER)\]\s*(?:Establish groove before vocal\.?|Extended vamp\s*[-\u2013\u2014]\s*end on visual cue\.?)?/gi;

/** A line that names what follows: in capitals, or a word or two before a colon. "Each chord gets two bars:" is an idea. */
const isHeading = (t: string): boolean =>
  t.length <= 64 && /[A-Za-z]{3}/.test(t) && !/^\[/.test(t) && !/[.!?]$/.test(t) &&
  (t === t.toUpperCase() || (/^[^:.,]{2,40}:$/.test(t) && t.split(' ').length <= 3 && (!/\d/.test(t) || !!sectionKind(t))));

/** A heading as a section's name: no asides, no quotes. */
const headingName = (t: string): string => {
  const s = tidyHeading(t).replace(/\s*\([^)]*\)\s*/g, ' ').replace(/"/g, '').replace(/\s+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const tidyHeading = (t: string): string => {
  const s = t.replace(/:$/, '').trim();
  return s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase().replace(/\bmark ([a-z])\b/, (_, c: string) => 'mark ' + c.toUpperCase()) : s;
};

const same = (s: string): string => s.toLowerCase().replace(/[^a-z0-9#]+/g, '');

// ─── Chords ──────────────────────────────────────────────────────────────────

const CHORD = /(^|[^\w#/])([A-G](?:#|b)?(?:maj|min|m|dim|aug|sus|add)?\d{0,2}(?:[#b]\d{1,2})?(?:\/[A-G](?:#|b)?)?)(?![\w#])/g;
/** Chord names in prose. A lone "A" is the article, so a bare letter doesn't count. */
function chordsIn(text: string): string[] {
  const out: string[] = [];
  text.replace(CHORD, (m, _pre: string, c: string) => { if (!/^[A-G]$/.test(c)) out.push(c); return m; });
  return out;
}

const STEPS: Record<string, number> = { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 };
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (root: string): number => (PITCH[root[0]] + (root[1] === '#' ? 1 : root[1] === 'b' ? 11 : 0)) % 12;

/** "iv7" in E → "Am7". null when it isn't a roman numeral. */
function fromRoman(cell: string, root: number): string | null {
  const m = /^([#b]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(m?)((?:maj)?\d*)$/.exec(cell);
  if (!m) return null;
  const minor = m[2] === m[2].toLowerCase() || m[3] === 'm';
  const at = root + STEPS[m[2].toUpperCase()] + (m[1] === '#' ? 1 : m[1] === 'b' ? 11 : 0);
  return NAMES[at % 12] + (minor ? 'm' : '') + m[4];
}

const keyRoot = (key: string | null | undefined): number | null => {
  const m = /^\s*([A-G][#b]?)/.exec(key ? plain(key) : '');
  return m ? pitch(m[1]) : null;
};

const count = (w: string): number => Number(w) || NUMBERS[w.toLowerCase()] || 0;
const COUNT = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|twelve|sixteen)';

/** Chords of one line, one per bar, when the line says how long each lasts. `span` = the bars it covers, if written. */
function barsOfLine(text: string, span: number | null): string[] | null {
  const repeat = (list: string[], n: number) => list.reduce<string[]>((a, c) => a.concat(Array<string>(n).fill(c)), []);
  const each = new RegExp(`\\(${COUNT} bars?\\)`, 'i').exec(text);
  const chords = chordsIn(text);
  if (!chords.length) return null;
  if (each) return repeat([chords[0]], count(each[1]));
  const lengths = [...text.matchAll(new RegExp(`(?:for|lasting)\\s+(?:another\\s+)?${COUNT} bars?`, 'gi'))].map((m) => count(m[1]));
  if (lengths.length === chords.length) {
    const out = chords.reduce<string[]>((a, c, i) => a.concat(Array<string>(lengths[i]).fill(c)), []);
    if (!span || out.length === span) return out;
  }
  return span && span % chords.length === 0 ? repeat(chords, span / chords.length) : null;
}

// ─── The form ────────────────────────────────────────────────────────────────

/** "Verse 16", "Chorus (8 bars) x2", "16-bar solo" → sections; [] when it names none. */
function piece(text: string): NotedSection[] {
  let t = plain(text).replace(/[.\s]+$/, '').trim();
  let times = 1;
  t = t.replace(/\s*(?:\bx\s*(\d)|(\d)\s*x)\b$/i, (_, a: string, b: string) => { times = Number(a || b); return ''; });
  let bars: number | null = null;
  t = t.replace(/\s*\(?\b(\d{1,3})[\s-]*(?:bars?|measures?)\b\)?\s*/i, (_, n: string) => { bars = Number(n); return ' '; }).trim();
  const kind = sectionKind(t);
  if (bars === null) {
    // "Verse 16" is sixteen bars; "Verse 2" is the second verse, and "Verse 2 16" both
    const m = /\s+(\d{1,3})$/.exec(t);
    if (m && (Number(m[1]) >= 4 || /\d\s+\d+$/.test(t) || kind === 'INTRO' || kind === 'OUTRO')) { bars = Number(m[1]); t = t.slice(0, m.index).trim(); }
  }
  const name = t.replace(/["|{}[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!/[A-Za-z]/.test(name) || (bars !== null && (bars < 1 || bars > 256))) return [];
  const one: NotedSection = { name: name.charAt(0).toUpperCase() + name.slice(1), bars };
  return Array.from({ length: Math.min(8, Math.max(1, times)) }, () => ({ ...one }));
}

/** A form somebody types: "Intro 4, Verse 16, Chorus 8 x2". null when no part of it reads as a section. */
export function readForm(text: string): NotedForm | null {
  const sections = plain(String(text || '')).split(/\s*(?:->|\u2192|=>|[,;>\n])\s*/).filter((p) => p.trim()).reduce<NotedSection[]>((a, p) => a.concat(piece(p)), []);
  return sections.length && sections.some((s) => s.bars !== null || sectionKind(s.name)) ? { sections: sections.slice(0, 60) } : null;
}

/** "Intro -> Verse -> Chorus" inside a sentence. */
function arrowForm(line: string): NotedForm | null {
  const parts = line.split(/\s*(?:->|\u2192|=>)\s*/);
  if (parts.length < 3) return null;
  const lead = /^(.*[:.])\s*([^:.]+)$/.exec(parts[0]);
  if (lead) parts[0] = lead[2];
  const form = readForm(parts.join(' -> '));
  if (!form || form.sections.filter((s) => sectionKind(s.name)).length < 2) return null;
  const of = lead && /"([^"]{2,60})"/.exec(lead[1]);
  return of ? { ...form, of: of[1] } : form;
}

/** "Verse 1: 16 bars", "Chorus (8 bars) x2", "Outro - 4 bars": a section and its length, and nothing else. */
const LISTED = /^([A-Za-z][A-Za-z0-9 '-]{2,30}?)\s*[:(\u2013-]?\s*(\d{1,3})[\s-]*bars?\)?\s*(?:x\s*\d|\d\s*x)?[.\s]*$/i;
const listed = (text: string): NotedSection[] => {
  const m = LISTED.exec(text.trim());
  return m && sectionKind(m[1]) && !/\b(?:for|the|then|in|on|at|after|before|of|to)\b/i.test(m[1]) ? piece(text.replace(/\s*[:\u2013]\s*|\s+-\s+/, ' ')) : [];
};

/** Lines, or parts of one line, that each give a section and its bars. Two at least; what stands between them is prose. */
function listedForm(text: string): NotedForm | null {
  const found = linesOf(text).reduce<NotedSection[][]>((a, l) => {
    const parts = l.text.split(/\s*[,;]\s*/).map(listed);
    return parts.every((p) => p.length) ? a.concat(parts) : a;
  }, []);
  return found.length > 1 ? { sections: found.reduce((a, p) => a.concat(p), []).slice(0, 60) } : null;
}

const CELL = '(?:[#b]?(?:VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)m?(?:maj)?\\d*|[A-G][#b]?(?:maj|min|m|dim)?\\d*)';
const GRID = new RegExp(`${CELL}(?:\\s*[-|](?:\\s*[-|])*\\s*${CELL}(?![\\w#]))+`, 'g');

/** "16-bar minor blues:" over a grid "i - iv - i - i | …", or a plain "12-bar blues". */
function bluesForm(text: string, key: string | null | undefined): NotedForm | null {
  const said = /\b(8|12|16|24)[\s-]bar\b/i.exec(text);
  if (!said || !/\bblues\b|\bI\s*-\s*IV\s*-\s*V\b/.test(text)) return null;
  const bars = Number(said[1]);
  const root = keyRoot(key);
  const name = `${bars}-bar form`;
  if (root !== null) {
    for (const run of text.match(GRID) || []) {
      const chords = run.split(/[\s|-]+/).filter(Boolean).map((c) => fromRoman(c, root) || c);
      if (chords.length === bars) return { sections: [{ name, bars, chords }] };
    }
  }
  const out: NotedSection = { name, bars, guess: true };
  if (bars === 12 && root !== null) {
    const minor = /\bminor blues\b/i.test(text);
    const chord = (step: number, m: boolean) => NAMES[(root + step) % 12] + (m ? 'm7' : '7');
    const I = chord(0, minor), IV = chord(5, minor), V = chord(7, false);
    out.chords = [I, /\bquick\b/i.test(text) ? IV : I, I, I, IV, IV, I, I, V, IV, I, V];
  }
  return { sections: [out] };
}

/** Notes written section by section, each under its own heading. */
function headedForm(text: string): NotedForm | null {
  const sections: (NotedSection & { found: string[]; whole: boolean })[] = [];
  let cur: (typeof sections)[number] | null = null;
  for (const { text: t } of linesOf(text)) {
    if (isHeading(t)) {
      const stated = /(\d{1,2})[\s-]bar/i.exec(t);
      if (sectionKind(t) || stated || !/:$/.test(t)) {
        cur = { name: headingName(t), bars: stated ? Number(stated[1]) : null, found: [], whole: true };
        sections.push(cur);
      }
      continue;
    }
    if (!cur) continue;
    const range = /\bbars?\s*(\d{1,2})\s*(?:-|to|\u2013)\s*(\d{1,2})\b/i.exec(t);
    const got = barsOfLine(t, range ? Number(range[2]) - Number(range[1]) + 1 : null);
    if (got) cur.found.push(...got);
    else if (range) cur.whole = false;
  }
  const kept = sections.filter((s) => sectionKind(s.name) || s.found.length);
  if (kept.length < 2 || !kept.some((s) => sectionKind(s.name))) return null;
  return {
    sections: kept.map(({ name, bars, found, whole }) => {
      const fits = whole && found.length > 0 && (bars === null || bars === found.length);
      return fits ? { name, bars: found.length, chords: found } : { name, bars };
    }),
  };
}

/** The key the notes give this song, or null. The key of the original record, or of the song they go into, isn't it. */
function saidKey(text: string): string | null {
  const re = /\b(?:key of|same key \(|blues in)\s*([A-G][#b]?)(?![a-z#])\s*(minor\b)?/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const before = text.slice(0, m.index).split(/[.\n]/).pop() || '';
    if (!/\boriginal(?:ly)?\b|\bsegues?\b|\btransition(?:s|ing)?\b/i.test(before)) return m[1] + (m[2] ? 'm' : '');
  }
  return null;
}

// ─── Reading ─────────────────────────────────────────────────────────────────

const ORDER: NoteField[] = ['intro_cue', 'form_harmony', 'transition_outro', 'general_notes', 'drums', 'bass', 'keys', 'guitar2', 'endingCue', 'global'];

/** All the notes of a song, as ideas with a place. `clean` = the hub's own repair for text an old PDF damaged. */
export function readNotes(fields: NoteFields, opts: { key?: string | null; clean?: (s: string) => string } = {}): BandNotesRead {
  const ideas: NoteIdea[] = [];
  const seen = new Map<string, NoteIdea[]>();
  const place = (i: Partial<NoteIdea>) => [i.kind, i.nth, i.at, i.under && same(i.under)].filter(Boolean).join('/');
  /** Adds an idea unless it was said already: the same words, for the same player and place, or for nobody and nowhere in particular. */
  const add = (idea: NoteIdea): void => {
    const id = same(idea.text);
    if (!id) return;
    const said = seen.get(id) || [];
    if (said.some((o) => (!idea.label || idea.label === o.label) && (!place(idea) || place(idea) === place(o)))) return;
    seen.set(id, said.concat(idea));
    ideas.push(idea);
  };
  const texts: string[] = [];
  let form: NotedForm | null = null;
  for (const field of ORDER) {
    const raw = fields[field];
    if (!raw || !raw.trim()) continue;
    const text = plain(opts.clean ? opts.clean(raw) : raw).replace(SET_TAGS, ' ').trim();
    if (!text) continue;
    texts.push(text);
    if (field === 'form_harmony' || field === 'global' || field === 'general_notes')
      form = form || headedForm(text) || linesOf(text).reduce<NotedForm | null>((f, l) => f || arrowForm(l.text), null) || listedForm(text) || bluesForm(text, opts.key || saidKey(text));

    const home: Where | null = field === 'intro_cue' ? { at: 'start' } : field === 'transition_outro' || field === 'endingCue' ? { at: 'end' } : null;
    let heading: { where: Where | null; under?: string } = { where: null };
    let lead: Where | null = null; // "During the solos:" speaks for the bullets under it
    const lines = linesOf(text);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (isHeading(line.text)) {
        const kind = sectionKind(line.text);
        // "STOP ON CUE" with nothing under it is an instruction in capitals, not a heading
        const bare = i + 1 === lines.length || isHeading(lines[i + 1].text);
        if (bare && !/:$/.test(line.text) && (!kind || line.text.split(' ').length > 3)) {
          add({ field, text: line.text, ...(FIELD_LABEL[field] ? { label: FIELD_LABEL[field] } : null), ...(whereOf(line.text) || home) });
          continue;
        }
        const nth = kind ? headingNth(line.text, kind) : undefined;
        heading = kind ? { where: kind === 'INTRO' ? { at: 'start' } : kind === 'OUTRO' ? { at: 'end' } : nth ? { kind, nth } : { kind } } : { where: null, under: headingName(line.text) };
        lead = null;
        continue;
      }
      if (!line.bullet) lead = null;
      let before: Where | null = null; // the sentence before it on the same line
      for (const sentence of sentences(line.text)) {
        const m = LABEL.exec(sentence);
        const label = m ? m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase() : FIELD_LABEL[field];
        const said = (m ? sentence.slice(m[0].length) : sentence).trim();
        if (!said) continue;
        const own = m && /ending/i.test(m[1]) ? { at: 'end' as const } : whereOf(said);
        // under "CHORUS", "same as the verse" is still about the chorus
        const where = heading.where && (!own || !own.nth) ? heading.where : home && (!own || home.at === 'end') ? (before && home.at !== 'end' ? before : home) : own || before || lead;
        if (own && own.kind) before = own;
        if (/:$/.test(said) && own && own.kind) lead = own;
        const bar = /\bbars?\s*(\d{1,2})\b/i.exec(said);
        add({
          field, text: said, ...(label ? { label } : null), ...(heading.under ? { under: heading.under } : null), ...where,
          ...(bar ? { bar: Number(bar[1]) } : null),
        });
      }
    }
  }
  const all = texts.join('\n');
  const bpm = /\b(\d{2,3})\s*bpm\b/i.exec(all);
  return {
    ideas, form,
    bpm: bpm && Number(bpm[1]) >= 20 && Number(bpm[1]) <= 400 ? Number(bpm[1]) : null,
    key: saidKey(all),
    straight: /\bstraight(?:,| 8ths?\b| eighths?\b| feel\b)/i.test(all),
  };
}

// ─── Notes on sections ───────────────────────────────────────────────────────

export interface PlacedNotes { sections: NoteIdea[][]; whole: NoteIdea[] }

/** The number in a section's own name: "Verse 2" is 2, even where the form has no Verse 1. */
const numberIn = (name: string): number => Number((/\s(\d)$/.exec(name) || [])[1]) || 0;

/** Each idea on the section it speaks of; the rest under `whole`. `type` is the form's own kind, when it has one. */
export function placeNotes(ideas: NoteIdea[], sections: { name: string; type?: string | null; bars?: number | null }[]): PlacedNotes {
  const out: PlacedNotes = { sections: sections.map(() => []), whole: [] };
  const kinds = sections.map((s) => s.type || sectionKind(s.name));
  for (const idea of ideas) {
    let hits: number[] = [];
    if (sections.length) {
      if (idea.at === 'start') hits = [0];
      else if (idea.at === 'end') hits = [sections.length - 1];
      else if (idea.kind) {
        const of = kinds.reduce<number[]>((a, k, i) => (k === idea.kind ? a.concat(i) : a), []);
        const nth = idea.nth === 'last' ? of[of.length - 1] : idea.nth ? of.find((i) => numberIn(sections[i].name) === idea.nth) ?? of[idea.nth - 1] : undefined;
        hits = idea.nth ? (nth === undefined ? [] : [nth]) : of;
      } else if (idea.under) hits = sections.reduce<number[]>((a, s, i) => (same(s.name) === same(idea.under || '') ? a.concat(i) : a), []);
      if (!hits.length && !idea.kind && idea.bar && sections.length === 1) hits = [0];
    }
    // "Verse 1: 16 bars" on a verse of sixteen says nothing new; where the form has another length, it stays to be seen
    const said = idea.label ? undefined : listed(idea.text)[0];
    if (said && hits.length && hits.every((i) => sections[i].bars === said.bars)) continue;
    if (hits.length) hits.forEach((i) => out.sections[i].push(idea));
    else out.whole.push(idea);
  }
  return out;
}

/** One line for a reader: "Drums: …", "Mark A: …". On the section it stood under, that name isn't said again. */
export const ideaText = (i: NoteIdea, on = ''): string => (i.under && same(i.under) !== same(on) ? i.under + ': ' : '') + (i.label ? i.label + ': ' : '') + i.text;

// ─── What doesn't agree ──────────────────────────────────────────────────────

export interface Disagreement { field: 'bpm' | 'key' | 'feel'; text: string }
export interface SongFacts { key?: string | null; bpm?: number | string | null; style?: string | null }

/** The song's own details against what its notes and its chart say. The song's details stay; someone has to look. */
export function disagreements(song: SongFacts, notes: BandNotesRead | null, chart: { key?: string | null; bpm?: number | null } | null): Disagreement[] {
  const out: Disagreement[] = [];
  const bpm = Number(song.bpm) || 0;
  const root = keyRoot(song.key);
  const off = (n: number | null | undefined) => !!n && !!bpm && Math.abs(n - bpm) >= 1;
  if (notes && off(notes.bpm)) out.push({ field: 'bpm', text: `The notes say ${notes.bpm} BPM; the song is set to ${bpm}.` });
  if (chart && off(chart.bpm)) out.push({ field: 'bpm', text: `The chart is at ${chart.bpm} BPM; the song is set to ${bpm}.` });
  const other = (k: string | null | undefined) => { const r = keyRoot(k); return r !== null && root !== null && r !== root; };
  if (notes && other(notes.key)) out.push({ field: 'key', text: `The notes say ${notes.key}; the song is in ${song.key}.` });
  if (chart && other(chart.key)) out.push({ field: 'key', text: `The chart is in ${chart.key}; the song is in ${song.key}.` });
  if (notes && notes.straight && /\b(?:shuffle|swing)\b/i.test(song.style || '')) out.push({ field: 'feel', text: `The notes say straight; the song's style is ${song.style}.` });
  return out;
}

const titleKey = (s: string): string => plain(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The song these notes go straight into ("segue into Red House"), out of `titles`; null when none is named. */
export function segueInto(ideas: NoteIdea[], own: string, titles: string[]): string | null {
  const mine = ` ${titleKey(own)} `;
  for (const { text } of ideas) {
    if (!/\bsegue\b|\btransition(?:s|ing)?\b/i.test(text)) continue;
    const to = /\b(?:in)?to\s+(?:the\s+)?(.+)$/i.exec(text);
    if (!to) continue;
    const said = titleKey(to[1]) + ' ';
    const hit = titles.filter((t) => { const k = titleKey(t); return k.length > 1 && said.startsWith(k + ' ') && !mine.includes(` ${k} `); })
      .sort((a, b) => b.length - a.length)[0];
    if (hit) return hit;
  }
  return null;
}

// ─── A chart to start from ───────────────────────────────────────────────────

/** The form as chart text. A section whose length nobody wrote gets its name and no bars: the reader marks the guess. */
export function formChart(song: { title: string; artist?: string; key?: string; bpm?: number | string; style?: string }, form: NotedForm | null): string {
  const out = [csmpnHeader(song)];
  for (const s of form ? form.sections : []) {
    out.push(`- ${s.name}`);
    const cells = s.chords || (s.bars ? Array<string>(s.bars).fill('N.C.') : []);
    for (let i = 0; i < cells.length; i += 4) out.push(`| ${cells.slice(i, i + 4).join(' | ')} |`);
    out.push('');
  }
  return out.join('\n').trimEnd() + '\n';
}
