import { test, expect } from "bun:test";
import {
  snap,
  confirmed,
  project,
  tracking,
  type Settings,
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

const device: Settings = {
  controls: { pan, tilt: { ...pan, value: 0 } },
  mode: 0,
  target: null,
  framing: 2,
  autoFrame: true,
  reset: false,
};
test("pending edits stay visible without mutating confirmed state", () => {
  const planned = project(device, { mode: 1, pan: 0 });
  expect(planned?.mode).toBe(1);
  expect(planned?.controls.pan?.value).toBe(0);
  expect(device.controls.pan?.value).toBe(3600);
  expect(device.mode).toBe(0);
  expect(confirmed(device, { mode: 1 })).toBeFalse();
  expect(confirmed({ ...device, mode: 255 }, { mode: 1 })).toBeFalse();
  expect(tracking(7)).toBeTrue();
});
test("a mode change waits for the actual gimbal position", () => {
  const state = { ...device, mode: 5 };
  expect(confirmed(state, { mode: 5 })).toBeFalse();
  expect(
    confirmed(
      { ...state, controls: { tilt: { ...pan, value: -324000 } } },
      { mode: 5 },
    ),
  ).toBeTrue();
});
test("a previous position one step away does not confirm a small move", () => {
  expect(confirmed(device, { pan: 0 })).toBeFalse();
  expect(confirmed(device, { pan: 3600 })).toBeTrue();
  const tilt = { ...pan, step: 360, value: 360 };
  expect(confirmed({ ...device, controls: { tilt } }, { tilt: 0 })).toBeFalse();
});
