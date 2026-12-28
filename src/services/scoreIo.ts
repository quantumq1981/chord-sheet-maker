// scoreIo.ts — everything that reads or writes a score with AlphaTab but draws nothing.
// One module so App.tsx can load it on demand (shell/lazyLibs.ts); never import it statically there.

export { loadScoreFromBytes, loadScoreFromMusicXml, scoreToAlphaTex, scoreToGpBytes, scoreToMidiBytes } from './scoreExport';
export { droppedSummary, fromAlphaTab } from '../write/fromAlphaTab';
export { editToGpBytes } from '../write/toAlphaTex';
export { editSeed } from '../shell/editSeed';
