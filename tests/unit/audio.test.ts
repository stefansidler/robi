import { describe, expect, it, vi } from 'vitest';
import { createGameAudio } from '../../src/audio';
import { generatePhrase } from '../../src/audio/music';

describe('synthesized audio', () => {
  it('waits for activation, and lets the game run without an audio device', () => {
    const createContext = vi.fn(() => null);
    const audio = createGameAudio({ createContext });
    audio.playMusic('garden');
    audio.handleEvent({ type: 'chargeFull' });
    expect(audio.state).toBe('locked');
    expect(createContext).not.toHaveBeenCalled();
    audio.unlock();
    audio.unlock();
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(audio.state).toBe('unsupported');
    audio.dispose();
  });
  it('keeps bounded, independent settings while locked', () => {
    const audio = createGameAudio({ settings: { music: 0, master: 0.25 } });
    audio.setSettings({ master: 9, music: NaN });
    const settings = audio.getSettings();
    settings.master = -1;
    expect(audio.getSettings()).toMatchObject({ master: 1, music: 0 });
  });
  it('makes repeatable but distinct music for the two robot environments', () => {
    const garden = generatePhrase('garden', 0, 17);
    expect(garden).toEqual(generatePhrase('garden', 0, 17));
    expect(garden).not.toEqual(generatePhrase('indoor', 0, 17));
    expect(garden.flat().every((note) => Number.isFinite(note.midi) && note.beats > 0)).toBe(true);
  });
});
