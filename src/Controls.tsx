import { useState, type ReactNode } from "react";
import {
  Slider,
  Loader,
  Switch,
  Tooltip,
  SegmentedControl,
  ActionIcon,
} from "@mantine/core";
import {
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Scan,
  RotateCcw,
  UserRound,
  Presentation,
  PictureInPicture2,
  ScanLine,
  UsersRound,
  Minus,
  Plus,
  ZoomIn,
  Focus,
  Sun,
  SunMedium,
  Palette,
  SlidersHorizontal,
  Contrast,
  Triangle,
  Lightbulb,
  Thermometer,
  type LucideIcon,
} from "lucide-react";
import {
  snap,
  tracking as isTracking,
  autoValue,
  type Settings,
  type Control,
  type Patch,
  type Controls,
} from "./model";

export function Tool({
  label,
  children,
  onClick,
  disabled,
  active,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <Tooltip label={label} withArrow openDelay={350}>
      <ActionIcon
        className="tool"
        aria-label={label}
        variant="subtle"
        color="gray"
        size={34}
        onClick={onClick}
        disabled={disabled}
        aria-pressed={active}
      >
        {children}
      </ActionIcon>
    </Tooltip>
  );
}

const modes = [
  [0, "Normal", UserRound],
  [6, "DeskView", PictureInPicture2],
  [4, "Whiteboard", Presentation],
  [5, "Overhead", ScanLine],
] as const;
type Props = {
  pending: Patch;
  mirror?: boolean;
  state?: Settings;
  change: (patch: Patch) => void;
};

export function move(
  controls: Controls,
  change: Props["change"],
  axis: string,
  direction: number,
) {
  const c = controls[axis];
  if (!c) return;
  const amount = axis === "zoom" ? 10 : 18000;
  change({ [axis]: snap(c, c.value + direction * Math.max(c.step, amount)) });
}

function Gimbal({ state, change, mirror, pending }: Props) {
  const c = state?.controls ?? {};
  const [drag, setDrag] = useState<number>();
  const z = c.zoom;
  const zoom = drag ?? z?.value ?? 100;
  const home = () => {
    const patch: Patch = {};
    if (state?.reset) patch.reset = 1;
    for (const key of ["pan", "tilt"]) if (c[key]) patch[key] = snap(c[key], 0);
    change(patch);
  };
  return (
    <section className="gimbal">
      <h3>Pan, tilt &amp; zoom</h3>
      <div className="gimbal-body">
        <div className="pad">
          {(
            [
              ["up", "tilt", 1, ChevronUp],
              ["left", "pan", -1, ChevronLeft],
              ["right", "pan", 1, ChevronRight],
              ["down", "tilt", -1, ChevronDown],
            ] as const
          ).map(([dir, axis, sign, Icon]) => (
            <button
              key={dir}
              className={"move-" + dir}
              aria-label={"Move " + dir}
              disabled={!c[axis]}
              onClick={() =>
                move(c, change, axis, mirror && axis === "pan" ? -sign : sign)
              }
            >
              <Icon size={20} />
            </button>
          ))}
          <Tooltip label="Recenter">
            <button
              aria-label="Recenter"
              className="center"
              onClick={home}
              disabled={!state?.reset && !c.pan && !c.tilt}
            >
              {"pan" in pending || "tilt" in pending ? (
                <Loader size={14} color="teal" />
              ) : (
                <Scan size={16} />
              )}
            </button>
          </Tooltip>
        </div>
        <div className="zoom">
          <div className="between">
            <span className="row">
              {"zoom" in pending ? (
                <Loader size={14} color="teal" />
              ) : (
                <ZoomIn size={16} />
              )}{" "}
              Zoom
            </span>
            <output>{(zoom / 100).toFixed(1)}×</output>
          </div>
          <div className="zoom-line">
            <button
              aria-label="Zoom out"
              disabled={!z || zoom <= z.min}
              onClick={() => move(c, change, "zoom", -1)}
            >
              <Minus size={15} />
            </button>
            <Slider
              thumbLabel="Zoom"
              value={zoom}
              min={z?.min ?? 100}
              max={z?.max ?? 400}
              step={z?.step ?? 1}
              disabled={!z}
              onChange={setDrag}
              onChangeEnd={(v) => {
                setDrag(undefined);
                change({ zoom: v });
              }}
              label={null}
            />
            <button
              aria-label="Zoom in"
              disabled={!z || zoom >= z.max}
              onClick={() => move(c, change, "zoom", 1)}
            >
              <Plus size={15} />
            </button>
          </div>
          <button
            className="reset"
            disabled={!z}
            onClick={() => z && change({ zoom: z.default })}
          >
            <RotateCcw size={13} />
            Reset zoom
          </button>
        </div>
      </div>
    </section>
  );
}

function Framing({ value }: { value: number }) {
  const scale = [0, 1.72, 1.15, 0.8][value];
  return (
    <svg width="42" height="32" viewBox="0 0 42 32" aria-hidden>
      <path
        stroke="currentColor"
        strokeWidth="1.4"
        fill="none"
        d="M1 9V3h6m28 0h6v6m0 14v6h-6M7 29H1v-6"
      />
      <svg x="3" y="3" width="36" height="26" overflow="hidden">
        <g
          fill="currentColor"
          transform={"translate(18 2) scale(" + scale + ")"}
        >
          <circle cy="4" r="3.6" />
          <path d="M-8 18v-5q0-4 5-4h6q5 0 5 4v5H6l-1-5v16H1L0 20l-1 9h-4V13l-1 5z" />
        </g>
      </svg>
    </svg>
  );
}

export function CameraControls({ state, change, mirror, pending }: Props) {
  const tracking = isTracking(state?.mode);
  const available = state?.mode != null;
  return (
    <>
      <section>
        <h3>Camera mode</h3>
        <div className="mode-grid">
          {modes.map(([value, title, Icon]) => (
            <button
              className="choice"
              key={value}
              disabled={!available}
              aria-pressed={value === (tracking ? 0 : (state?.mode ?? 0))}
              aria-busy={pending.mode === value}
              onClick={() => change({ mode: value })}
            >
              {pending.mode === value ? (
                <Loader size={21} color="teal" />
              ) : (
                <Icon size={22} strokeWidth={1.7} />
              )}
              {title}
            </button>
          ))}
        </div>
      </section>
      <section className="tracking">
        <div className="between">
          <h3 className="row">
            AI tracking
            {("mode" in pending || "target" in pending) && (
              <Loader size={14} color="teal" />
            )}
          </h3>
          <Switch
            aria-label="AI tracking"
            size="md"
            color="teal"
            disabled={!available}
            checked={tracking}
            onChange={(e) => change({ mode: e.currentTarget.checked ? 1 : 0 })}
          />
        </div>
        {state?.autoFrame && (
          <SegmentedControl
            fullWidth
            aria-label="Tracking behavior"
            disabled={!tracking}
            value={state.mode === 7 ? "7" : "1"}
            onChange={(value) => change({ mode: Number(value) })}
            data={[
              {
                value: "1",
                label: (
                  <span className="row">
                    <UserRound size={15} />
                    Follow
                  </span>
                ),
              },
              {
                value: "7",
                label: (
                  <span className="row">
                    <UsersRound size={16} />
                    Auto frame
                  </span>
                ),
              },
            ]}
          />
        )}
        {(!state || state.target != null) && (
          <SegmentedControl
            fullWidth
            aria-label="Tracking target"
            disabled={!tracking}
            value={String(state?.target ?? 0)}
            onChange={(v) => change({ target: Number(v) })}
            data={[
              {
                value: "0",
                label: (
                  <span className="row">
                    <UserRound size={15} />
                    Single
                  </span>
                ),
              },
              {
                value: "1",
                label: (
                  <span className="row">
                    <UsersRound size={16} />
                    Group
                  </span>
                ),
              },
            ]}
          />
        )}
        {(!state || state.framing != null) && (
          <>
            <h4>Framing</h4>
            <div className="frame-grid">
              {["Head", "Half body", "Full body"].map((title, i) => (
                <button
                  className="choice"
                  key={title}
                  aria-pressed={i + 1 === (state?.framing ?? 2)}
                  disabled={!tracking}
                  onClick={() => change({ framing: i + 1 })}
                >
                  {pending.framing === i + 1 ? (
                    <Loader size={26} color="teal" />
                  ) : (
                    <Framing value={i + 1} />
                  )}
                  {title}
                </button>
              ))}
            </div>
          </>
        )}
      </section>
      <Gimbal pending={pending} state={state} change={change} mirror={mirror} />
    </>
  );
}

const imageFields: [string, string, LucideIcon, string?][] = [
  ["exposure", "Exposure", Sun, "exposureAuto"],
  ["temperature", "White balance", Thermometer, "whiteAuto"],
  ["focus", "Focus", Focus, "focusAuto"],
  ["brightness", "Brightness", SunMedium],
  ["contrast", "Contrast", Contrast],
  ["saturation", "Saturation", Palette],
  ["sharpness", "Sharpness", Triangle],
  ["gain", "Gain", SlidersHorizontal, "gainAuto"],
  ["backlight", "Backlight compensation", Lightbulb],
];

function Adjustment({
  field,
  busy,
  c,
  automatic,
  change,
}: {
  busy: boolean;
  field: (typeof imageFields)[number];
  c?: Control;
  automatic?: Control;
  change: Props["change"];
}) {
  const [name, title, Icon, auto] = field;
  const [drag, setDrag] = useState<number>();
  const enabled = !!(
    auto &&
    automatic &&
    automatic.value === autoValue(auto, automatic)
  );
  const toggleable =
    auto !== "exposureAuto" ||
    !automatic?.choices ||
    (automatic.choices.includes(1) &&
      automatic.choices.includes(autoValue(auto, automatic)));
  return (
    <div className="adjustment">
      <div className="between">
        <span className="row">
          {busy ? <Loader size={14} color="teal" /> : <Icon size={16} />}
          {title}
        </span>
        <span className="row">
          {toggleable && auto && automatic && (
            <Switch
              size="xs"
              label="Auto"
              aria-label={"Auto " + title}
              checked={enabled}
              onChange={(e) =>
                change({
                  [auto]: e.currentTarget.checked
                    ? autoValue(auto, automatic)
                    : auto === "exposureAuto"
                      ? 1
                      : 0,
                })
              }
            />
          )}
          <output>
            {drag ?? c?.value ?? "—"}
            {name === "temperature" && c ? " K" : ""}
          </output>
        </span>
      </div>
      <Slider
        thumbLabel={title}
        label={null}
        disabled={enabled || !c}
        min={c?.min ?? 0}
        max={c?.max ?? 100}
        step={c?.step ?? 1}
        value={drag ?? c?.value ?? 50}
        onChange={setDrag}
        onChangeEnd={(v) => {
          setDrag(undefined);
          change({ [name]: v });
        }}
      />
    </div>
  );
}

export function ImageControls({ state, change, pending }: Props) {
  const c = state?.controls ?? {};
  const flickerAutoReadOnly =
    c.flicker?.value === 3 && !c.flicker.choices?.includes(3);
  const fields = imageFields.filter(
    ([key, , , auto]) => !state || c[key] || (auto && c[auto]),
  );
  function reset() {
    const patch: Patch = {};
    for (const [key, , , auto] of fields) {
      if (auto && c[auto]) {
        const ctrl = c[auto];
        patch[auto] = ctrl.default;
        if (ctrl.default === autoValue(auto, ctrl)) continue;
      }
      if (c[key]) patch[key] = c[key].default;
    }
    if (c.flicker?.choices?.includes(c.flicker.default))
      patch.flicker = c.flicker.default;
    change(patch);
  }
  return (
    <section className="image-controls">
      <div className="between">
        <h3>Image settings</h3>
        <button
          className="reset"
          disabled={!state || (!fields.length && !c.flicker)}
          onClick={reset}
        >
          <RotateCcw size={13} />
          Reset all
        </button>
      </div>
      {fields.map((field) => (
        <Adjustment
          key={field[0]}
          busy={field[0] in pending || (!!field[3] && field[3] in pending)}
          field={field}
          c={c[field[0]]}
          automatic={field[3] ? c[field[3]] : undefined}
          change={change}
        />
      ))}
      {c.flicker && (
        <div className="adjustment">
          <div className="between">
            Anti-flicker{" "}
            {"flicker" in pending ? <Loader size={14} color="teal" /> : null}
          </div>
          <SegmentedControl
            fullWidth
            aria-label="Anti-flicker"
            value={String(c.flicker.value)}
            onChange={(value) => change({ flicker: Number(value) })}
            data={[
              ...(c.flicker.choices ?? []),
              ...(flickerAutoReadOnly ? [3] : []),
            ].map((value) => ({
              disabled: value === 3 && flickerAutoReadOnly,
              value: String(value),
              label: ["Off", "50 Hz", "60 Hz", "Auto"][value],
            }))}
          />
          {flickerAutoReadOnly && (
            <p className="flicker-note">
              This driver can’t restore Auto after you switch to a manual
              frequency.
            </p>
          )}
        </div>
      )}
      {!fields.length && !c.flicker && <p>No image controls available.</p>}
    </section>
  );
}
