import { describe, expect, it } from 'vitest';
import { createAudio, type Sound } from '../../src/audio/engine';

const ALL: Sound[] = ['hammer', 'hammerSoft', 'figureHammer', 'saw', 'pluck', 'bell', 'bellSmall', 'splash', 'coins', 'wind', 'gull', 'foghorn', 'quill', 'glass', 'chord', 'fanfare', 'paper', 'creak', 'bottle'];

describe('Ton ohne AudioContext', () => {
  it('wirft nie und bleibt still', () => {
    const a = createAudio();
    expect(() => {
      a.unlock();
      for (const s of ALL) a.play(s, { pitch: 2, gain: 0.5 });
      expect(a.playOnGrid('figureHammer')).toBe(0);
      a.setVolumes({ master: 2, fx: -1, ambience: NaN });
      a.setEnabled(false); a.setRhythmic(false);
      a.setAmbience({ on: true, coast: 'ice', winter: true });
      a.suspend(); a.resume();
    }).not.toThrow();
    expect(a.ready).toBe(false);
  });
});
