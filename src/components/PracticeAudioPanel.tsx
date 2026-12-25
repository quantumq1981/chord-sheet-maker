import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  activeLoop, clampRate, formatPercent, formatPrecise, formatTime, MAX_CENTS, MAX_RATE, MAX_SEMITONES, MIN_RATE, RATE_STEP,
  waveformView,
} from '../audio/practiceTransport';
import { usePracticeAudio } from '../hooks/usePracticeAudio';
import Icon from '../shell/Icon';
import FreeMusicSearch, { type PickedMusic } from './FreeMusicSearch';
import Waveform from './Waveform';

const ACCEPT = '.mp3,.wav,.ogg,.m4a';
const QUICK_RATES = [0.5, 0.6, 0.7, 0.8, 0.9, 1];
const SKIP_SECONDS = 5;
/** One press on A or B's − and +. */
const NUDGE_SECONDS = 0.05;
const RESTS = [0, 1, 2, 4];
const TRAINER_STEPS = [0.02, 0.05, 0.1];
const TRAINER_REPEATS = [1, 2, 4, 8];

type Props = {
  /** Shown. Folded away, the recording goes on playing. */
  open: boolean;
  /** False once the user leaves Chart: playback pauses, since its controls are gone. */
  onScreen: boolean;
};

type StepperProps = { name: string; value: ReactNode; less: string; more: string; onLess?: () => void; onMore?: () => void };

/** − value + ; a missing handler is a button that can go no further. */
function Stepper({ name, value, less, more, onLess, onMore }: StepperProps) {
  return (
    <span className="practice-audio__stepper" role="group" aria-label={name}>
      <button type="button" className="btn-quiet" aria-label={less} disabled={!onLess} onClick={onLess}>−</button>
      <output className="practice-audio__value" aria-label={name}>{value}</output>
      <button type="button" className="btn-quiet" aria-label={more} disabled={!onMore} onClick={onMore}>+</button>
    </span>
  );
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n).replace('-', '−'));

export default function PracticeAudioPanel({ open, onScreen }: Props) {
  const audio = usePracticeAudio();
  const [finding, setFinding] = useState(false);
  const [credit, setCredit] = useState<PickedMusic['credit']>();
  const [zoomed, setZoomed] = useState(false);
  /** Folded, only the waveform and the transport stay above the chart. */
  const [settingsOpen, setSettingsOpen] = useState(true);
  const { fileName, isLoading, isLoaded, isPlaying, currentTime, duration, peaks, playbackRate, pitchSemitones, pitchCents,
    loop, rest, trainer, volume, pass, passRate, error, pause } = audio;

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
  const { start: loopStart, end: loopEnd } = loop;
  const hasLoop = loopStart !== null && loopEnd !== null;
  const looping = activeLoop(loop) !== null;
  const trainerNote = !looping ? 'Needs a loop.'
    : playbackRate === trainer.to ? `The speed is already ${formatPercent(trainer.to)}: set a slower one to start from.`
      : isPlaying ? `Repeat ${pass + 1}, at ${formatPercent(passRate)}.` : `Starts at ${formatPercent(playbackRate)}.`;
  const pitch = pitchSemitones + pitchCents / 100;
  const summary = [formatPercent(trainer.enabled && isPlaying ? passRate : playbackRate), pitch !== 0 && `${signed(pitch)} st`, looping && 'loop on']
    .filter(Boolean).join(' · ');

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

      {isLoaded && peaks && (
        <>
          <Waveform peaks={peaks} duration={duration} view={waveformView(loop, zoomed, duration)} currentTime={currentTime} loop={loop}
            onSeek={audio.seek} onMove={audio.moveLoop} onPassage={audio.loopPassage} />

          <div className="practice-audio__play">
            <div className="transport" role="group" aria-label="Recording playback">
              <button type="button" className="transport__btn" aria-label={isPlaying ? 'Pause recording' : 'Play recording'}
                onClick={() => { if (isPlaying) pause(); else void audio.play(); }}>
                <Icon name={isPlaying ? 'pause' : 'play'} />
              </button>
              <button type="button" className="transport__btn" aria-label="Stop recording" onClick={audio.stop}>
                <Icon name="stop" />
              </button>
              <span className="transport__time">{formatTime(currentTime)} / {formatTime(duration)}</span>
            </div>
            <div className="practice-audio__row">
              <button type="button" className="btn-quiet" aria-label={`Back ${SKIP_SECONDS} seconds`} onClick={() => audio.skip(-SKIP_SECONDS)}>−{SKIP_SECONDS} s</button>
              <button type="button" className="btn-quiet" aria-label={`Forward ${SKIP_SECONDS} seconds`} onClick={() => audio.skip(SKIP_SECONDS)}>+{SKIP_SECONDS} s</button>
            </div>
            <label className="practice-audio__volume">
              Volume
              <input type="range" min={0} max={1} step={0.01} value={volume} aria-valuetext={formatPercent(volume)}
                onChange={(e) => audio.setVolume(Number(e.target.value))} />
            </label>
            <button type="button" className="btn-quiet practice-audio__find" aria-expanded={settingsOpen} aria-controls="practice-audio-settings"
              onClick={() => setSettingsOpen((o) => !o)}>
              {settingsOpen ? 'Hide speed, pitch and loop' : `Speed, pitch and loop · ${summary}`}
            </button>
          </div>

          <div id="practice-audio-settings" className="practice-audio__controls" hidden={!settingsOpen}>
            <fieldset>
              <legend>Speed</legend>
              <div className="practice-audio__row">
                <input type="range" min={MIN_RATE} max={MAX_RATE} step={RATE_STEP} value={playbackRate}
                  aria-label="Speed" aria-valuetext={formatPercent(playbackRate)}
                  onChange={(e) => audio.setPlaybackRate(Number(e.target.value))} />
                <Stepper name="Speed in percent" value={formatPercent(playbackRate)} less="1% slower" more="1% faster"
                  onLess={playbackRate > MIN_RATE ? () => audio.setPlaybackRate(playbackRate - RATE_STEP) : undefined}
                  onMore={playbackRate < MAX_RATE ? () => audio.setPlaybackRate(playbackRate + RATE_STEP) : undefined} />
                {QUICK_RATES.map((rate) => (
                  <button key={rate} type="button" className="btn-quiet" aria-pressed={playbackRate === rate}
                    onClick={() => audio.setPlaybackRate(rate)}>
                    {formatPercent(rate)}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend>Pitch</legend>
              <div className="practice-audio__row">
                <Stepper name="Pitch in semitones" value={`${signed(pitchSemitones)} st`} less="Pitch down a semitone" more="Pitch up a semitone"
                  onLess={pitchSemitones > -MAX_SEMITONES ? () => audio.setPitchSemitones(pitchSemitones - 1) : undefined}
                  onMore={pitchSemitones < MAX_SEMITONES ? () => audio.setPitchSemitones(pitchSemitones + 1) : undefined} />
                <button type="button" className="btn-quiet" disabled={pitchSemitones === 0 && pitchCents === 0}
                  onClick={() => { audio.setPitchSemitones(0); audio.setPitchCents(0); }}>Reset pitch</button>
              </div>
              <label className="practice-audio__fine">
                <span>Fine tune · {signed(pitchCents)} cents</span>
                <input type="range" min={-MAX_CENTS} max={MAX_CENTS} step={1} value={pitchCents} aria-valuetext={`${signed(pitchCents)} cents`}
                  onChange={(e) => audio.setPitchCents(Number(e.target.value))} />
              </label>
            </fieldset>

            <fieldset>
              <legend>Loop</legend>
              <div className="practice-audio__row">
                <button type="button" className="btn-quiet" onClick={audio.setLoopA}>Set A</button>
                <button type="button" className="btn-quiet" onClick={audio.setLoopB}>Set B</button>
                <button type="button" className="btn-quiet" aria-pressed={loop.enabled} disabled={!hasLoop} onClick={audio.toggleLoop}>
                  {loop.enabled ? 'Loop on' : 'Loop off'}
                </button>
                <button type="button" className="btn-quiet" aria-pressed={zoomed && hasLoop} disabled={!hasLoop} onClick={() => setZoomed((z) => !z)}>
                  Zoom to loop
                </button>
                <button type="button" className="btn-quiet" disabled={loopStart === null && loopEnd === null} onClick={audio.clearLoop}>
                  Clear loop
                </button>
              </div>
              {hasLoop ? (
                <div className="practice-audio__row">
                  <Stepper name="Loop start (A)" value={`A ${formatPrecise(loopStart)}`} less="Loop start earlier" more="Loop start later"
                    onLess={() => audio.moveLoop('start', loopStart - NUDGE_SECONDS)} onMore={() => audio.moveLoop('start', loopStart + NUDGE_SECONDS)} />
                  <Stepper name="Loop end (B)" value={`B ${formatPrecise(loopEnd)}`} less="Loop end earlier" more="Loop end later"
                    onLess={() => audio.moveLoop('end', loopEnd - NUDGE_SECONDS)} onMore={() => audio.moveLoop('end', loopEnd + NUDGE_SECONDS)} />
                </div>
              ) : (
                <p className="setting-hint">
                  {loopStart === null ? 'Drag across the waveform, or press Set A and Set B while it plays.' : `A is at ${formatPrecise(loopStart)}. Now set B.`}
                </p>
              )}
            </fieldset>

            <fieldset>
              <legend>Repeats</legend>
              <div className="practice-audio__row">
                <label className="practice-audio__choice">
                  Pause between
                  <select value={rest} onChange={(e) => audio.setRest(Number(e.target.value))}>
                    {RESTS.map((s) => <option key={s} value={s}>{s === 0 ? 'None' : `${s} s`}</option>)}
                  </select>
                </label>
                <button type="button" className="btn-quiet" aria-pressed={trainer.enabled}
                  onClick={() => audio.setTrainer({ enabled: !trainer.enabled })}>
                  Speed trainer {trainer.enabled ? 'on' : 'off'}
                </button>
              </div>
              {trainer.enabled && (
                <>
                  <div className="practice-audio__row">
                    <label className="practice-audio__choice">
                      Change by
                      <select value={trainer.step} onChange={(e) => audio.setTrainer({ step: Number(e.target.value) })}>
                        {TRAINER_STEPS.map((s) => <option key={s} value={s}>{formatPercent(s)}</option>)}
                      </select>
                    </label>
                    <label className="practice-audio__choice">
                      every
                      <select value={trainer.every} onChange={(e) => audio.setTrainer({ every: Number(e.target.value) })}>
                        {TRAINER_REPEATS.map((n) => <option key={n} value={n}>{n === 1 ? 'repeat' : `${n} repeats`}</option>)}
                      </select>
                    </label>
                    <span className="practice-audio__choice">up to</span>
                    <Stepper name="Trainer's last speed" value={formatPercent(trainer.to)} less="Trainer: end 5% slower" more="Trainer: end 5% faster"
                      onLess={trainer.to > MIN_RATE ? () => audio.setTrainer({ to: clampRate(trainer.to - 0.05) }) : undefined}
                      onMore={trainer.to < MAX_RATE ? () => audio.setTrainer({ to: clampRate(trainer.to + 0.05) }) : undefined} />
                  </div>
                  <p className="setting-hint" role="status">{trainerNote}</p>
                </>
              )}
            </fieldset>
          </div>
        </>
      )}
    </section>
  );
}
