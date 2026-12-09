import { describe, expect, it, vi } from 'vitest';
import { createPlaybook, paintbox } from '../../src/storage';

function memory(initial: string | null = null) {
  let saved = initial;
  return {
    getItem: () => saved,
    setItem: vi.fn((_key: string, value: string) => {
      saved = value;
    }),
    removeItem: () => {
      saved = null;
    },
  };
}

describe('the playbook', () => {
  it('keeps the best optional stars per level without writing on weaker replays', () => {
    const disk = memory();
    const book = createPlaybook(disk);
    book.recordStars('kitchen', 2);
    book.recordStars('kitchen', 1);
    book.recordStars('kitchen', 2);
    expect(disk.setItem).toHaveBeenCalledTimes(1);
    expect(createPlaybook(disk).stars('kitchen')).toBe(2);
    expect(book.stars('front-lawn')).toBe(0);
  });

  it('restores paint, settings and the one-time tutorial; reset only removes this game save', () => {
    const disk = memory();
    let book = createPlaybook(disk);
    const original = book.settings;
    expect(book.robotTint('vacuum')).not.toBe(book.robotTint('mower'));
    book.setSettings({
      batteryMode: 'off',
      volume: 0,
      music: false,
      style: 'joystick',
      cameraView: 'third-person',
    });
    book.setTint(paintbox[3].color);
    book.markPlugSeen();
    book.recordStars('pond-yard', 3);
    book = createPlaybook(disk);
    expect(book.settings).toEqual({
      batteryMode: 'off',
      volume: 0,
      music: false,
      style: 'joystick',
      cameraView: 'third-person',
    });
    expect(book.robotTint('mower')).toBe(paintbox[3].color);
    expect(book.plugSeen).toBe(true);
    book.reset();
    const clean = createPlaybook(disk);
    expect(clean.settings).toEqual(original);
    expect(clean.tint).toBeNull();
    expect(clean.stars('pond-yard')).toBe(0);
    expect(clean.plugSeen).toBe(false);
  });

  it('salvages valid fields and rejects malformed or unexpected data', () => {
    const baseline = createPlaybook(null);
    for (const broken of ['{', '"oops"', '[]', 'null']) {
      expect(createPlaybook(memory(broken)).settings).toEqual(baseline.settings);
    }
    const book = createPlaybook(
      memory(
        '{"settings":{"volume":12,"music":false,"style":{},"batteryMode":"fast"},"stars":{"__proto__":3,"kitchen":8,"front-lawn":"2"},"tint":"red","plugSeen":"true"}',
      ),
    );
    expect(book.settings).toEqual({ ...baseline.settings, volume: 1, music: false });
    expect(book.stars('kitchen')).toBe(3);
    expect(book.stars('__proto__')).toBe(0);
    expect(book.stars('front-lawn')).toBe(0);
    expect(book.tint).toBeNull();
    expect(book.plugSeen).toBe(false);
  });

  it('remains usable when every storage operation throws', () => {
    const denied = () => {
      throw new Error('Storage unavailable');
    };
    const book = createPlaybook({ getItem: denied, setItem: denied, removeItem: denied });
    book.recordStars('kitchen', 3);
    book.setSettings({ ...book.settings, batteryMode: 'relaxed' });
    expect(book.stars('kitchen')).toBe(3);
    expect(book.settings.batteryMode).toBe('relaxed');
    book.reset();
    expect(book.stars('kitchen')).toBe(0);
  });
});
