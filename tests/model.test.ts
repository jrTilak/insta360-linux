import { test, expect } from "bun:test";
import {
  snap,
  preferredFormat,
  formatLabel,
  autoValue,
  position,
} from "../src/model";

const pan = { min: -7200, max: 7200, step: 3600, default: 0, value: 3600 };
test("pan and tilt respect driver limits and step size", () => {
  expect(snap(pan, 5401)).toBe(7200);
  expect(snap(pan, -4000)).toBe(-3600);
  expect(snap(pan, -80000)).toBe(-7200);
});
test("presets only include supported position controls", () => {
  expect(position({ pan, brightness: pan })).toEqual({ pan: 3600 });
});
test("auto exposure follows the device menu", () => {
  expect(autoValue("exposureAuto", { ...pan, choices: [0, 1] })).toBe(0);
  expect(autoValue("exposureAuto", { ...pan, choices: [1, 3] })).toBe(3);
});
test("stored resolution is only selected when available", () => {
  const hd = { width: 1280, height: 720, fps: 30 };
  const full = { width: 1920, height: 1080, fps: 60 };
  expect(preferredFormat([full, hd], null)).toEqual(hd);
  expect(preferredFormat([hd, full], formatLabel(full))).toEqual(full);
  expect(preferredFormat([hd], formatLabel(full))).toEqual(hd);
  expect(preferredFormat([], null)).toBeUndefined();
});
