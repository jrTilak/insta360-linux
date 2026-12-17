export type Camera = { id: string; key: string; name: string };
export type Format = { width: number; height: number; fps: number };
export type Control = {
  min: number;
  max: number;
  step: number;
  value: number;
  default: number;
  choices?: number[];
};
export type Controls = Record<string, Control | undefined>;
export type Settings = {
  controls: Controls;
  mode: number | null;
  framing: number | null;
  target: number | null;
  reset: boolean;
};
export type Patch = Record<string, number>;
export type Preset = { position: Patch; title: string };

export function snap(c: Control, value: number) {
  const steps = Math.min(
    Math.floor((c.max - c.min) / c.step),
    Math.max(0, Math.round((value - c.min) / c.step)),
  );
  return c.min + steps * c.step;
}
export function position(controls: Controls) {
  const values: Patch = {};
  for (const name of ["pan", "tilt", "zoom"]) {
    const c = controls[name];
    if (c) values[name] = c.value;
  }
  return values;
}
export function autoValue(name: string, c: Control) {
  return name === "exposureAuto"
    ? (c.choices?.includes(3) ?? c.max >= 3)
      ? 3
      : 0
    : 1;
}
export function formatLabel(f: Format) {
  return f.width + " × " + f.height + " · " + f.fps + " fps";
}
export function preferredFormat(formats: Format[], preference: string | null) {
  return (
    formats.find((f) => formatLabel(f) === preference) ??
    formats.find((f) => f.width === 1280 && f.height === 720 && f.fps === 30) ??
    formats.find(
      (f) => f.width === 1920 && f.height === 1080 && f.fps === 30,
    ) ??
    formats[0]
  );
}
