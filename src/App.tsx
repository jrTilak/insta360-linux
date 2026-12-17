import { useEffect, useRef, useState } from "react";
import {
  Button,
  Menu,
  Modal,
  Switch,
  TextInput,
  Tabs,
  Loader,
  Kbd,
} from "@mantine/core";
import {
  Video,
  VideoOff,
  ChevronDown,
  Check,
  RefreshCw,
  FlipHorizontal,
  Maximize,
  Minimize,
  Settings2,
  SlidersHorizontal,
  Plus,
  Ellipsis,
  RotateCw,
  Pencil,
  Trash2,
  X,
  Keyboard,
  Focus,
} from "lucide-react";
import { useCamera, useDevices, usePreview } from "./hooks";
import { formatLabel, position, snap, tracking, type Preset } from "./model";
import { CameraControls, ImageControls, Tool, move } from "./Controls";

function useOption(key: string, initial = false) {
  const [value, set] = useState(
    () => JSON.parse(localStorage.getItem(key) ?? String(initial)) as boolean,
  );
  return [
    value,
    () => {
      localStorage.setItem(key, String(!value));
      set(!value);
    },
  ] as const;
}

export default function App() {
  const devices = useDevices();
  return (
    <Workspace
      key={devices.device?.key + ":" + devices.device?.id}
      discovery={devices}
    />
  );
}

function Workspace({
  discovery: d,
}: {
  discovery: ReturnType<typeof useDevices>;
}) {
  const camera = d.device;
  const {
    settings,
    formats,
    format,
    selectFormat,
    change,
    readPosition,
    pending,
    busy,
    searching,
    load,
    loading,
    error,
    setError,
  } = useCamera(camera);
  const [autoplay, toggleAutoplay] = useOption("autoplay", true);
  const [enabled, setEnabled] = useState(autoplay);
  const [mirror, toggleMirror] = useOption("mirror");
  const [expanded, expand] = useState(false);
  const [preferences, showPreferences] = useState(false);
  const [shortcuts, showShortcuts] = useState(false);
  const [editing, edit] = useState<number>();
  const [title, rename] = useState("");
  const preview = usePreview(camera?.id, format, enabled);
  const { image, streaming } = preview;
  const controls = settings?.controls ?? {};
  const storeKey = "positions:" + camera?.key;
  const [presets, setPresets] = useState<(Preset | null)[]>(() => {
    try {
      return (
        JSON.parse(localStorage.getItem(storeKey) ?? "null") ??
        Array(6).fill(null)
      );
    } catch {
      return Array(6).fill(null);
    }
  });
  const stored = useRef(presets);
  const canSave = !!(controls.pan || controls.tilt || controls.zoom);
  const startPoint = useRef<{ x: number; y: number } | undefined>(undefined);
  function update(index: number, preset: Preset | null) {
    const next = stored.current.map((p, i) => (i === index ? preset : p));
    try {
      localStorage.setItem(storeKey, JSON.stringify(next));
      stored.current = next;
      setPresets(next);
    } catch {
      setError("Couldn't save preset. Check available storage.");
    }
  }
  const [slot, setSlot] = useState<number>();
  const [progress, setProgress] = useState(false);
  useEffect(() => {
    if (!busy) {
      setProgress(false);
      return;
    }
    const timer = window.setTimeout(() => setProgress(true), 160);
    return () => window.clearTimeout(timer);
  }, [busy]);
  async function save(index: number) {
    if (!canSave || slot !== undefined) return;
    setSlot(index);
    await readPosition((controls) => {
      const current = position(controls);
      if (!Object.keys(current).length) throw new Error("Position unavailable");
      update(index, {
        title: stored.current[index]?.title ?? "Preset " + (index + 1),
        position: current,
      });
    });
    setSlot(undefined);
  }
  async function recall(preset: Preset) {
    if (slot !== undefined) return;
    setSlot(presets.indexOf(preset));
    const patch: Record<string, number> = {};
    for (const [key, value] of Object.entries(preset.position)) {
      const c = controls[key];
      if (c && (value < c.min || value > c.max)) {
        setSlot(undefined);
        setError(
          "This preset contains an invalid position. Update it before recalling.",
        );
        return;
      }
      if (c) patch[key] = snap(c, value);
    }
    await change(patch, "Recalling position");
    setSlot(undefined);
  }
  function retry() {
    if (!camera) {
      d.refresh(true);
      return;
    }
    if (!settings || !format) load();
    else if (preview.error) preview.retry();
    else setEnabled(true);
  }
  const failed = d.error || (!settings && error) || preview.error;
  const waiting = d.scanning || loading || !!(enabled && format && !failed);
  const emptyTitle = failed
    ? "Camera unavailable"
    : !camera
      ? "Connect your Insta360 Link"
      : loading
        ? "Connecting…"
        : !format
          ? "Preview unavailable"
          : enabled
            ? "Starting preview…"
            : "Preview off";
  const sub =
    failed ||
    (!camera
      ? "Plug the camera into a USB port to get started."
      : loading
        ? ""
        : !format
          ? "No compatible MJPEG format found."
          : enabled
            ? ""
            : "Camera controls are still available.");
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        preferences ||
        shortcuts ||
        editing !== undefined ||
        e.metaKey ||
        e.altKey ||
        e.ctrlKey
      )
        return;
      if (e.key === "Escape") expand(false);
      if (
        (e.target as HTMLElement)?.closest(
          'input[type="text"],textarea,[role="menuitem"],[contenteditable]',
        )
      )
        return;

      if (e.key === "?") showShortcuts(true);
      const k = e.key.toLowerCase();
      if (e.repeat && !k.startsWith("arrow") && !["+", "=", "-"].includes(k))
        return;

      if (k === "m") toggleMirror();
      if (k === "f") expand(!expanded);
      if (!camera) return;
      if (k === "v") setEnabled(!enabled);
      if (k === "t" && settings?.mode != null && !e.repeat)
        change({ mode: tracking(settings.mode) ? 0 : 1 });
      if (
        k.startsWith("arrow") &&
        (e.target as HTMLElement)?.closest(
          '[role="tab"],.mantine-Slider-root,input[type="radio"]',
        )
      )
        return;
      if (k === "arrowleft" || k === "arrowright")
        move(
          controls,
          change,
          "pan",
          (k === "arrowright" ? 1 : -1) * (mirror ? -1 : 1),
        );
      if (k === "arrowup" || k === "arrowdown")
        move(controls, change, "tilt", k === "arrowup" ? 1 : -1);
      if (["+", "=", "-"].includes(k))
        move(controls, change, "zoom", k === "-" ? -1 : 1);
      if (/^Digit[1-6]$/.test(e.code) && !e.repeat) {
        const i = Number(e.code.slice(-1)) - 1;
        const preset = presets[i];
        if (e.shiftKey) save(i);
        else if (preset) recall(preset);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <div className={"app" + (expanded ? " expanded" : "")}>
      <header>
        <img src="/link.svg" alt="" width={31} />
        <h1>Insta360 Link</h1>
        <span className="divider" />
        {d.devices.length > 1 ? (
          <Menu>
            <Menu.Target>
              <button className="row">
                {camera.name}
                <ChevronDown size={14} />
              </button>
            </Menu.Target>
            <Menu.Dropdown>
              {d.devices.map((c) => (
                <Menu.Item key={c.id} onClick={() => d.select(c.id)}>
                  {c.name} · {c.id}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        ) : (
          <span
            className={"status" + (settings ? " connected" : "")}
            role="status"
          >
            <i />
            {settings ? "Connected" : camera ? "Detected" : "Disconnected"}
          </span>
        )}
        <div className="spacer" />
        {format && (
          <Menu position="bottom-end">
            <Menu.Target>
              <button className="format row">
                {formatLabel(format)}
                <ChevronDown size={15} />
              </button>
            </Menu.Target>
            <Menu.Dropdown className="formats">
              {formats.map((f, i) => (
                <Menu.Item
                  key={i}
                  onClick={() => selectFormat(f)}
                  rightSection={format === f ? <Check size={14} /> : null}
                >
                  {formatLabel(f)}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        )}
        <Tool label="Keyboard shortcuts" onClick={() => showShortcuts(true)}>
          <Keyboard />
        </Tool>
        <Tool label="Preferences" onClick={() => showPreferences(true)}>
          <Settings2 />
        </Tool>
      </header>
      <main>
        <div className="left">
          <div className="monitor">
            <div className={"screen" + (streaming ? " playing" : "")}>
              <div
                className="feed"
                style={{
                  aspectRatio: format
                    ? format.width + "/" + format.height
                    : "16/9",
                }}
                onPointerDown={(e) => {
                  if (!streaming) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  startPoint.current = { x: e.clientX, y: e.clientY };
                }}
                onPointerCancel={() => {
                  startPoint.current = undefined;
                }}
                onPointerUp={(e) => {
                  const start = startPoint.current;
                  startPoint.current = undefined;
                  if (!start) return;
                  const dx =
                      (e.clientX - start.x) / e.currentTarget.clientWidth,
                    dy = (e.clientY - start.y) / e.currentTarget.clientHeight;
                  if (Math.hypot(dx, dy) < 0.012) return;
                  const patch: Record<string, number> = {};
                  const factor = 100 / (controls.zoom?.value || 100);
                  if (controls.pan)
                    patch.pan = snap(
                      controls.pan,
                      controls.pan.value +
                        dx * 252000 * factor * (mirror ? 1 : -1),
                    );
                  if (controls.tilt)
                    patch.tilt = snap(
                      controls.tilt,
                      controls.tilt.value + dy * 144000 * factor,
                    );
                  if (Object.keys(patch).length) change(patch);
                }}
              >
                <img
                  ref={image}
                  draggable={false}
                  style={{ transform: mirror ? "scaleX(-1)" : "none" }}
                  alt="Live camera preview"
                />
              </div>
              {!streaming ? (
                <div className="empty">
                  {!camera ? (
                    <img className="drawing" src="/camera.svg" alt="" />
                  ) : waiting ? (
                    <Loader color="teal" />
                  ) : (
                    <VideoOff size={46} strokeWidth={1.4} />
                  )}
                  <h2>{emptyTitle}</h2>
                  <p>{sub}</p>
                  {!waiting || !camera ? (
                    <Button
                      variant="default"
                      size="sm"
                      leftSection={
                        !camera || failed || !format ? (
                          <RefreshCw size={15} />
                        ) : (
                          <Video size={16} />
                        )
                      }
                      loading={d.scanning}
                      onClick={retry}
                    >
                      {!camera
                        ? "Search again"
                        : failed || !format
                          ? "Try again"
                          : "Start preview"}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="live">
                  <i /> Live
                </div>
              )}
            </div>
            <div className="toolbar">
              <button
                className="row toggle"
                disabled={!format}
                onClick={() => setEnabled(!enabled)}
              >
                {enabled && format ? (
                  <Video size={17} />
                ) : (
                  <VideoOff size={17} />
                )}
                {enabled && format ? "Stop preview" : "Start preview"}
              </button>
              <span className="progress" role="status" aria-live="polite">
                {progress && busy ? (
                  <>
                    <Loader size={14} color="teal" />
                    {busy}…
                  </>
                ) : searching && tracking(settings?.mode) ? (
                  "Looking for a person…"
                ) : null}
              </span>
              <div className="spacer" />
              <Tool
                label="Mirror preview"
                active={mirror}
                onClick={toggleMirror}
              >
                <FlipHorizontal />
              </Tool>
              <span className="divider" />
              <Tool
                label={expanded ? "Restore layout" : "Expand preview"}
                onClick={() => expand(!expanded)}
              >
                {expanded ? <Minimize /> : <Maximize />}
              </Tool>
            </div>
          </div>
          <section className="presets">
            <h3>Position presets</h3>
            <div className="slots">
              {presets.map((p, i) => (
                <div className={"slot" + (p ? " saved" : "")} key={i}>
                  <button
                    disabled={!canSave || slot !== undefined}
                    aria-busy={slot === i}
                    onClick={() => (p ? recall(p) : save(i))}
                    aria-label={
                      p ? "Recall " + p.title : "Save position " + (i + 1)
                    }
                  >
                    {slot === i ? (
                      <Loader size={18} color="teal" />
                    ) : p ? (
                      <Focus size={21} />
                    ) : (
                      <Plus size={20} />
                    )}
                    <span>{p?.title ?? "Preset " + (i + 1)}</span>
                  </button>
                  {p && (
                    <Menu position="top-end">
                      <Menu.Target>
                        <button
                          className="more"
                          disabled={slot !== undefined}
                          aria-label={"Edit preset " + (i + 1)}
                        >
                          <Ellipsis size={15} />
                        </button>
                      </Menu.Target>
                      <Menu.Dropdown>
                        <Menu.Item
                          leftSection={<RotateCw size={15} />}
                          onClick={() => save(i)}
                        >
                          Update position
                        </Menu.Item>
                        <Menu.Item
                          leftSection={<Pencil size={15} />}
                          onClick={() => {
                            rename(p.title);
                            edit(i);
                          }}
                        >
                          Rename
                        </Menu.Item>
                        <Menu.Item
                          color="red"
                          leftSection={<Trash2 size={15} />}
                          onClick={() => update(i, null)}
                        >
                          Delete
                        </Menu.Item>
                      </Menu.Dropdown>
                    </Menu>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
        <Tabs defaultValue="camera" className="sidebar">
          <Tabs.List grow>
            <Tabs.Tab value="camera" leftSection={<Video size={17} />}>
              Camera
            </Tabs.Tab>
            <Tabs.Tab
              value="image"
              leftSection={<SlidersHorizontal size={16} />}
            >
              Image
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="camera">
            <CameraControls
              pending={pending}
              mirror={mirror}
              state={settings}
              change={change}
            />
          </Tabs.Panel>
          <Tabs.Panel value="image">
            <ImageControls pending={pending} state={settings} change={change} />
          </Tabs.Panel>
        </Tabs>
      </main>
      {settings && error && (
        <div role="alert" className="toast">
          {error}
          <Tool
            label="Dismiss"
            onClick={() => {
              setError("");
            }}
          >
            <X />
          </Tool>
        </div>
      )}
      <Modal
        opened={preferences}
        onClose={() => showPreferences(false)}
        title="Preferences"
        centered
      >
        <div className="options">
          <Switch
            label="Start preview when a camera connects"
            checked={autoplay}
            onChange={toggleAutoplay}
          />
          <Switch
            label="Mirror preview"
            checked={mirror}
            onChange={toggleMirror}
          />
        </div>
      </Modal>
      <Modal
        opened={shortcuts}
        onClose={() => showShortcuts(false)}
        title="Keyboard shortcuts"
        centered
      >
        {Object.entries({
          "Pan and tilt": "← ↑ ↓ →",
          Zoom: "+ / −",
          "Toggle tracking": "T",
          "Toggle preview": "V",
          "Mirror preview": "M",
          "Expand preview": "F",
          "Recall position": "1 – 6",
          "Save position": "Shift + 1 – 6",
          "Show shortcuts": "?",
        }).map(([label, key]) => (
          <div className="between shortcut" key={label}>
            {label}
            <Kbd>{key}</Kbd>
          </div>
        ))}
      </Modal>
      <Modal
        opened={editing !== undefined}
        onClose={() => edit(undefined)}
        title="Rename preset"
        centered
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (editing !== undefined && presets[editing] && title.trim()) {
              update(editing, { ...presets[editing], title: title.trim() });
              edit(undefined);
            }
          }}
        >
          <TextInput
            aria-label="Name"
            data-autofocus
            maxLength={30}
            value={title}
            onChange={(e) => rename(e.currentTarget.value)}
          />
          <Button mt="md" type="submit" disabled={!title.trim()}>
            Save
          </Button>
        </form>
      </Modal>
    </div>
  );
}
