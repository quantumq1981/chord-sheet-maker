import { useEffect, useState, type ChangeEvent } from 'react';
import { formatTime, MAX_RATE, MAX_SEMITONES, MIN_RATE, RATE_STEP } from '../audio/practiceTransport';
import { usePracticeAudio } from '../hooks/usePracticeAudio';
import Icon from '../shell/Icon';
import FreeMusicSearch, { type PickedMusic } from './FreeMusicSearch';

const ACCEPT = '.mp3,.wav,.ogg,.m4a';
const QUICK_RATES = [0.5, 0.75, 0.85, 1];

type Props = {
  /** Shown. Folded away, the recording goes on playing. */
  open: boolean;
  /** False once the user leaves Chart: playback pauses, since its controls are gone. */
  onScreen: boolean;
};

export default function PracticeAudioPanel({ open, onScreen }: Props) {
  const audio = usePracticeAudio();
  const [finding, setFinding] = useState(false);
  const [credit, setCredit] = useState<PickedMusic['credit']>();
  const { fileName, isLoading, isLoaded, isPlaying, currentTime, duration, playbackRate, pitchSemitones,
    loopEnabled, loopStart, loopEnd, error, pause } = audio;

  useEffect(() => { if (!onScreen) pause(); }, [onScreen, pause]);

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // the same file can be chosen again
    if (!file) return;
    setCredit(undefined);
    void audio.loadFile(file);
  };
  const onPick = (music: PickedMusic) => {
    setCredit(music.credit);
    setFinding(false); // folded, not cleared: the results are there to pick another
    void audio.loadUrl(music.url, music.name);
  };
  const time = `${formatTime(currentTime)} / ${formatTime(duration)}`;
  const hasLoop = loopStart !== null && loopEnd !== null;

  return (
    <section className="practice-audio" aria-labelledby="practice-audio-title" hidden={!open}>
      <div className="practice-audio__head">
        <h2 id="practice-audio-title" className="practice-audio__title">Practice audio</h2>
        <label className="upload-btn">
          {fileName ? 'Change recording' : 'Choose a recording'}
          <input type="file" accept={ACCEPT} onChange={onFile} />
        </label>
        <button type="button" className="btn-quiet practice-audio__find" aria-expanded={finding} aria-controls="practice-audio-find"
          onClick={() => setFinding((f) => !f)}>
          Find free music
        </button>
        <span className="practice-audio__file" title={fileName} role="status">
          {isLoading ? `Loading ${fileName}…` : fileName || 'MP3, WAV, OGG or M4A. It stays on this device.'}
        </span>
      </div>
      {credit && <p className="setting-hint"><a href={credit.href} target="_blank" rel="noopener noreferrer">{credit.text}</a></p>}
      <div id="practice-audio-find" hidden={!finding}><FreeMusicSearch onPick={onPick} /></div>
      {error && <p role="alert" className="practice-audio__error">{error}</p>}

      {isLoaded && (
        <>
          <div className="practice-audio__play">
            <div className="transport" role="group" aria-label="Recording playback">
              <button type="button" className="transport__btn" aria-label={isPlaying ? 'Pause recording' : 'Play recording'}
                onClick={() => { if (isPlaying) pause(); else void audio.play(); }}>
                <Icon name={isPlaying ? 'pause' : 'play'} />
              </button>
              <button type="button" className="transport__btn" aria-label="Stop recording" onClick={audio.stop}>
                <Icon name="stop" />
              </button>
              <span className="transport__time">{time}</span>
            </div>
            <input type="range" min={0} max={duration} step={0.01} value={currentTime}
              aria-label="Position" aria-valuetext={time}
              onChange={(e) => audio.seek(Number(e.target.value))} />
          </div>

          <div className="practice-audio__controls">
            <fieldset>
              <legend>Speed · {playbackRate.toFixed(2)}x</legend>
              <div className="practice-audio__row">
                <input type="range" min={MIN_RATE} max={MAX_RATE} step={RATE_STEP} value={playbackRate}
                  aria-label="Speed" aria-valuetext={`${playbackRate.toFixed(2)}x`}
                  onChange={(e) => audio.setPlaybackRate(Number(e.target.value))} />
                {QUICK_RATES.map((rate) => (
                  <button key={rate} type="button" className="btn-quiet" aria-pressed={playbackRate === rate}
                    onClick={() => audio.setPlaybackRate(rate)}>
                    {rate === 1 ? '1.0' : rate}x
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend>Pitch · semitones</legend>
              <div className="practice-audio__row">
                <button type="button" className="btn-quiet" aria-label="Pitch down a semitone"
                  disabled={pitchSemitones <= -MAX_SEMITONES} onClick={() => audio.setPitchSemitones(pitchSemitones - 1)}>−</button>
                <output className="practice-audio__value" aria-label="Pitch in semitones">
                  {pitchSemitones > 0 ? `+${pitchSemitones}` : pitchSemitones}
                </output>
                <button type="button" className="btn-quiet" aria-label="Pitch up a semitone"
                  disabled={pitchSemitones >= MAX_SEMITONES} onClick={() => audio.setPitchSemitones(pitchSemitones + 1)}>+</button>
                <button type="button" className="btn-quiet" aria-label="Reset pitch"
                  disabled={pitchSemitones === 0} onClick={() => audio.setPitchSemitones(0)}>Reset</button>
              </div>
            </fieldset>

            <fieldset>
              <legend>
                Loop · A {loopStart === null ? '–' : formatTime(loopStart)} · B {loopEnd === null ? '–' : formatTime(loopEnd)}
              </legend>
              <div className="practice-audio__row">
                <button type="button" className="btn-quiet" onClick={audio.setLoopA}>Set A</button>
                <button type="button" className="btn-quiet" onClick={audio.setLoopB}>Set B</button>
                <button type="button" className="btn-quiet" aria-pressed={loopEnabled} disabled={!hasLoop} onClick={audio.toggleLoop}>
                  {loopEnabled ? 'Loop on' : 'Loop off'}
                </button>
                <button type="button" className="btn-quiet" disabled={loopStart === null && loopEnd === null} onClick={audio.clearLoop}>
                  Clear loop
                </button>
              </div>
            </fieldset>
          </div>
        </>
      )}
    </section>
  );
}
