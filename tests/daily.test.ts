import { describe, expect, it } from "vitest";
import {
  dayKey,
  dayNumber,
  formatFolio,
  formatGameDay,
  getPhoto,
  msUntilNextDay,
  photoForDay,
  photoNumberForDay,
  PHOTOS,
  thumbSrc,
  todaysPhoto,
} from "@/features/game/daily";
import { LOOK, treat } from "@/features/game/Photo";

const at = (iso: string) => Date.parse(iso);

describe("the photo list", () => {
  it("has between 100 and 200 photos, each with a file and a credit", () => {
    expect(PHOTOS.length).toBeGreaterThanOrEqual(100);
    expect(PHOTOS.length).toBeLessThanOrEqual(200);
    for (const photo of PHOTOS) {
      expect(photo.src).toBe(`/photos/${photo.id}.jpg`);
      expect(photo.author.trim()).not.toBe("");
      expect(photo.source).toMatch(/^https:\/\/unsplash\.com\//);
    }
  });

  it("has no photo twice", () => {
    expect(new Set(PHOTOS.map((p) => p.id)).size).toBe(PHOTOS.length);
  });

  it("finds a photo by id, and nothing for an unknown id", () => {
    expect(getPhoto(PHOTOS[3].id)).toBe(PHOTOS[3]);
    expect(getPhoto("no-such-photo")).toBeNull();
    expect(getPhoto(null)).toBeNull();
  });

  it("keeps the small copy beside the large one", () => {
    expect(thumbSrc(PHOTOS[0])).toBe(`/photos/thumb/${PHOTOS[0].id}.jpg`);
  });
});

describe("the game day", () => {
  it("changes at midnight in New York and not before", () => {
    // December: Eastern Standard Time, five hours behind UTC.
    expect(dayKey(at("2026-12-10T05:00:00.000Z"))).toBe("2026-12-10");
    expect(dayKey(at("2026-12-11T04:59:59.999Z"))).toBe("2026-12-10");
    expect(dayKey(at("2026-12-11T05:00:00.000Z"))).toBe("2026-12-11");
    expect(dayKey(at("2026-12-11T03:00:00.000Z"))).toBe("2026-12-10"); // already the 11th in London, still the 10th in New York
    expect(dayNumber(at("2026-12-11T05:00:00.000Z"))).toBe(dayNumber(at("2026-12-10T17:00:00Z")) + 1);
    // July: Eastern Daylight Time, four hours behind.
    expect(dayKey(at("2026-07-01T03:59:59.999Z"))).toBe("2026-06-30");
    expect(dayKey(at("2026-07-01T04:00:00.000Z"))).toBe("2026-07-01");
  });

  it("keeps the same photo for a date as when the day changed at midnight UTC", () => {
    expect(dayNumber(at("2026-12-10T17:00:00Z"))).toBe(Math.floor(at("2026-12-10T17:00:00Z") / 86_400_000));
  });

  it("counts down to the next midnight in New York", () => {
    expect(msUntilNextDay(at("2026-12-10T05:00:00.000Z"))).toBe(86_400_000);
    expect(msUntilNextDay(at("2026-12-10T18:00:00.000Z"))).toBe(11 * 3_600_000);
    expect(msUntilNextDay(at("2026-12-11T04:59:59.000Z"))).toBe(1000);
    expect(msUntilNextDay(at("2026-07-01T04:00:00.000Z"))).toBe(86_400_000);
  });

  it("copes with the clocks changing", () => {
    // 8 March 2026: the clocks go forward, so the day is 23 hours long.
    expect(msUntilNextDay(at("2026-03-08T05:00:00.000Z"))).toBe(23 * 3_600_000);
    expect(msUntilNextDay(at("2026-03-08T12:00:00.000Z"))).toBe(16 * 3_600_000);
    expect(dayKey(at("2026-03-09T03:59:59.000Z"))).toBe("2026-03-08");
    expect(dayKey(at("2026-03-09T04:00:00.000Z"))).toBe("2026-03-09");
    // 1 November 2026: the clocks go back, so the day is 25 hours long.
    expect(msUntilNextDay(at("2026-11-01T04:00:00.000Z"))).toBe(25 * 3_600_000);
    expect(msUntilNextDay(at("2026-11-01T12:00:00.000Z"))).toBe(17 * 3_600_000);
    expect(dayKey(at("2026-11-02T04:59:59.000Z"))).toBe("2026-11-01");
    expect(dayKey(at("2026-11-02T05:00:00.000Z"))).toBe("2026-11-02");
  });

  it("writes the day out in words", () => {
    expect(formatGameDay("2026-12-10")).toBe("Thu 10 Dec 2026");
    expect(formatFolio("2026-12-10")).toBe("Thu Dec 10");
    expect(formatFolio("2027-01-01")).toBe("Fri Jan 1");
  });
});

describe("the photo of the day", () => {
  it("is the same all day, for everybody", () => {
    const morning = todaysPhoto(at("2026-12-10T05:00:01Z"));
    expect(todaysPhoto(at("2026-12-10T13:30:00Z"))).toBe(morning);
    expect(todaysPhoto(at("2026-12-11T04:59:59Z"))).toBe(morning);
  });

  it("changes the next day", () => {
    expect(todaysPhoto(at("2026-12-11T05:00:00Z"))).not.toBe(todaysPhoto(at("2026-12-11T04:59:59Z")));
  });

  it("shows every photo once before any comes round again", () => {
    const start = dayNumber(at("2026-12-10T00:00:00Z"));
    const seen = new Set<string>();
    for (let i = 0; i < PHOTOS.length; i++) seen.add(photoForDay(start + i).id);
    expect(seen.size).toBe(PHOTOS.length);
    expect(photoForDay(start + PHOTOS.length)).toBe(photoForDay(start));
  });

  it("does not simply follow the order of the list", () => {
    const start = dayNumber(at("2026-12-10T00:00:00Z"));
    const inListOrder = PHOTOS.every((_, i) => photoForDay(start + i) === PHOTOS[(PHOTOS.indexOf(photoForDay(start)) + i) % PHOTOS.length]);
    expect(inListOrder).toBe(false);
  });

  it("numbers the days of a cycle from 1 to the number of photos", () => {
    const start = dayNumber(at("2026-12-10T00:00:00Z"));
    const numbers = Array.from({ length: PHOTOS.length }, (_, i) => photoNumberForDay(start + i));
    expect(Math.min(...numbers)).toBe(1);
    expect(Math.max(...numbers)).toBe(PHOTOS.length);
    expect(new Set(numbers).size).toBe(PHOTOS.length);
  });

  it("copes with days before 1970", () => {
    expect(PHOTOS).toContain(photoForDay(-5));
    expect(photoNumberForDay(-5)).toBeGreaterThanOrEqual(1);
  });
});

describe("the photo treatment", () => {
  const flat = (value: number, width = 16, height = 16) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = data[i + 1] = data[i + 2] = value;
      data[i + 3] = 255;
    }
    return data;
  };
  const tones = (data: Uint8ClampedArray) => {
    const out: number[] = [];
    for (let i = 0; i < data.length; i += 4) out.push(data[i]);
    return out;
  };

  it("gives the same result every time (the grain does not shimmer)", () => {
    const a = flat(128);
    const b = flat(128);
    treat(a, 16, 16);
    treat(b, 16, 16);
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it("keeps the picture viewable: a mid grey stays near mid grey", () => {
    const data = flat(128);
    treat(data, 16, 16);
    const values = tones(data);
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    expect(Math.abs(mean - 128)).toBeLessThan(8);
    expect(Math.max(...values) - Math.min(...values)).toBeLessThan(2 * LOOK.grain + 2 * (255 / (LOOK.levels - 1)) + 2);
  });

  it("pulls pure black and pure white in, for the flat printed look", () => {
    const black = flat(0);
    const white = flat(255);
    treat(black, 16, 16, { ...LOOK, grain: 0, levels: 256 });
    treat(white, 16, 16, { ...LOOK, grain: 0, levels: 256 });
    expect(tones(black).every((v) => Math.abs(v - LOOK.black) <= 1)).toBe(true);
    expect(tones(white).every((v) => Math.abs(v - LOOK.white) <= 1)).toBe(true);
  });

  it("leaves a grey grey, and never touches transparency", () => {
    const data = flat(90);
    treat(data, 16, 16);
    for (let i = 0; i < data.length; i += 4) {
      expect(data[i]).toBe(data[i + 1]);
      expect(data[i]).toBe(data[i + 2]);
      expect(data[i + 3]).toBe(255);
    }
  });

  it("dithers down to the set number of tones", () => {
    const width = 64;
    const data = new Uint8ClampedArray(width * 4 * 4);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = x * 4;
        data[i + 3] = 255;
      }
    treat(data, width, 4, { desaturate: 0, black: 0, white: 255, grain: 0, levels: 4 });
    expect(new Set(tones(data)).size).toBeLessThanOrEqual(4);
  });
});
