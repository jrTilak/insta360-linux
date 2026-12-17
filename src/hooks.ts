import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  formatLabel,
  confirmed,
  project,
  preferredFormat,
  type Camera,
  type Format,
  type Patch,
  type Settings,
} from "./model";

function explain(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("Permission denied"))
    return "Camera access denied. Check your video device permissions.";
  if (message.includes("busy"))
    return "Camera in use. Close the other preview and try again.";
  return message;
}

export function useDevices() {
  const [devices, setDevices] = useState<Camera[]>([]);
  const [selected, select] = useState("");
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async (manual = false) => {
    if (manual) setScanning(true);
    try {
      const next = isTauri() ? await invoke<Camera[]>("devices") : [];
      setDevices((prev) =>
        JSON.stringify(prev) === JSON.stringify(next) ? prev : next,
      );
      setError("");
    } catch (e) {
      setError(explain(e));
    }
    if (manual) window.setTimeout(() => setScanning(false), 600);
  }, []);
  useEffect(() => {
    refresh();
    const interval = window.setInterval(() => refresh(), 2000);
    return () => window.clearInterval(interval);
  }, [refresh]);
  const device = devices.find((d) => d.id === selected) ?? devices[0];
  return { devices, device, select, refresh, scanning, error };
}

const delay = (ms: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));
type Task = { patch: Patch; label: string };

function describe(patch: Patch) {
  if ("mode" in patch) return "Switching mode";
  if ("pan" in patch || "tilt" in patch) return "Moving camera";
  if ("zoom" in patch) return "Adjusting zoom";
  if ("framing" in patch || "target" in patch) return "Adjusting framing";
  return "Updating image";
}

export function useCamera(camera: Camera | undefined) {
  const [actual, setActual] = useState<Settings>();
  const [formats, setFormats] = useState<Format[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!!camera);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [searching, setSearching] = useState(false);
  const queue = useRef(Promise.resolve());
  const alive = useRef(true);
  const revision = useRef(0);
  const active = useRef<Task[]>([]);
  const lastMode = useRef<number | null>(null);
  const preferredKey = "format:" + camera?.key;
  const [preference, prefer] = useState(() =>
    localStorage.getItem(preferredKey),
  );
  const format = preferredFormat(formats, preference);
  const selectFormat = (f: Format) => {
    prefer(formatLabel(f));
    localStorage.setItem(preferredKey, formatLabel(f));
  };
  const request = useCallback(
    (patch: Patch = {}) =>
      invoke<Settings>("settings", {
        id: camera?.id,
        changes: Object.entries(patch).map(([name, value]) => ({
          name,
          value,
        })),
      }),
    [camera?.id],
  );

  const publish = useCallback((state: Settings, requested?: number) => {
    // Link 2 reports 0xff while changing modes or acquiring a subject.
    const waiting = state.mode === 255;
    const mode = waiting
      ? requested === 1
        ? 1
        : (lastMode.current ?? 0)
      : state.mode;
    lastMode.current = mode;
    setSearching(waiting && mode === 1);
    setActual({ ...state, mode });
  }, []);
  const load = useCallback(async () => {
    if (!camera) return;
    setLoading(true);
    try {
      const [state, options] = await Promise.all([
        request(),
        invoke<Format[]>("formats", { id: camera.id }),
      ]);
      publish(state);
      setFormats(options);
      setError("");
    } catch (e) {
      setError(explain(e));
    } finally {
      setLoading(false);
    }
  }, [camera?.id, request, publish]);
  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  // Pick up physical button presses, tracking movement and delayed firmware
  // changes. Never apply an idle read across a user command.
  useEffect(() => {
    if (!camera || !actual || loading) return;
    let cancelled = false;
    const version = revision.current;
    let reading = false;
    const refresh = async () => {
      if (reading || active.current.length || document.hidden) return;
      reading = true;
      try {
        const state = await request();
        if (!cancelled && version === revision.current) publish(state);
      } catch {
        /* Discovery handles unplugging. */
      } finally {
        reading = false;
      }
    };
    const timer = window.setInterval(refresh, searching ? 650 : 1800);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [camera, actual, searching, loading, request, publish, tasks]);

  const run = useCallback(
    (task: Task, work: () => Promise<void>) => {
      revision.current++;
      active.current = [...active.current, task];
      setTasks(active.current);
      setError("");
      queue.current = queue.current.then(async () => {
        try {
          if (alive.current) await work();
        } catch (e) {
          if (!alive.current) return;
          setError(explain(e));
          try {
            publish(await request());
          } catch {}
        } finally {
          active.current = active.current.filter((item) => item !== task);
          if (alive.current) setTasks(active.current);
        }
      });
      return queue.current;
    },
    [publish, request],
  );

  const pending: Patch = Object.assign({}, ...tasks.map((t) => t.patch));
  const settings = project(actual, pending);
  function change(patch: Patch, label?: string) {
    if (!camera || !settings || !Object.keys(patch).length) return;
    const manual = "pan" in patch || "tilt" in patch;
    const leaveMode = manual && !!settings.mode;
    const action = label ?? describe(patch);
    const task = {
      patch: leaveMode ? { mode: 0, ...patch } : patch,
      label: action,
    };
    return run(task, async () => {
      // Collapse repeated position or slider changes without skipping intervening actions.
      const superseded = () => {
        const next = active.current[1];
        return (
          next && Object.keys(task.patch).every((key) => key in next.patch)
        );
      };
      if (superseded()) return;
      async function apply(values: Patch) {
        let state = await request(values);
        const isMode = "mode" in values;
        const waits = isMode ? [180, 350, 550, 750, 900] : [100, 220, 400, 650];
        for (const ms of waits) {
          if (!alive.current) return;
          if (confirmed(state, values)) break;
          if (superseded() && (!isMode || state.mode === 255)) return;
          await delay(ms);
          if (!alive.current) return;
          state = await request();
        }
        const acquiring =
          state.autoFrame && values.mode === 1 && state.mode === 255;
        if (!acquiring && !confirmed(state, values)) {
          throw new Error(
            isMode
              ? "Mode change not confirmed. Start a live preview and try again."
              : "The camera did not confirm the change. Please try again.",
          );
        }
        publish(state, values.mode);
      }
      if (leaveMode) await apply({ mode: 0 });
      if (alive.current) await apply(patch);
    });
  }
  function readPosition(save: (controls: Settings["controls"]) => void) {
    return run({ patch: {}, label: "Saving position" }, async () => {
      const state = await request();
      if (!alive.current) return;
      publish(state);
      save(state.controls);
    });
  }
  return {
    settings,
    formats,
    format,
    selectFormat,
    change,
    readPosition,
    load,
    loading,
    error,
    setError,
    pending,
    busy: tasks[0]?.label,
    searching,
  };
}
let session = 0;
export function usePreview(
  id: string | undefined,
  format: Format | undefined,
  enabled: boolean,
) {
  const image = useRef<HTMLImageElement>(null);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    setError("");
    setStreaming(false);
    if (!enabled || !id || !format) return;
    const token = ++session;
    let cancelled = false;
    let url = "";
    async function run() {
      try {
        await invoke("start", { id, format, token });
        let missed = 0;
        let firstFrame = true;
        while (!cancelled) {
          if (missed >= 10)
            throw new Error("No video received. Reconnect the camera.");
          const payload = await invoke<ArrayBuffer | number[]>("frame", {
            token,
          });
          if (cancelled) break;
          const bytes = new Uint8Array(payload);
          if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
            missed++;
            continue;
          }
          const next = URL.createObjectURL(
            new Blob([bytes], { type: "image/jpeg" }),
          );
          if (image.current) image.current.src = next;
          if (url) URL.revokeObjectURL(url);
          url = next;
          if (image.current && (firstFrame || !image.current.naturalWidth)) {
            try {
              await image.current.decode();
            } catch {
              // Some cameras send a partial JPEG while starting a stream.
              missed++;
              continue;
            }
            if (cancelled) break;
            firstFrame = false;
          }
          missed = 0;
          setStreaming(true);
          await new Promise(requestAnimationFrame);
        }
      } catch (e) {
        if (!cancelled) {
          setError(explain(e));
          setStreaming(false);
        }
      } finally {
        await invoke("stop", { token }).catch(() => {});
      }
    }
    run();
    return () => {
      cancelled = true;
      if (image.current) image.current.removeAttribute("src");
      if (url) URL.revokeObjectURL(url);
      void invoke("stop", { token }).catch(() => {});
    };
  }, [id, format, enabled, attempt]);
  return { image, streaming, error, retry: () => retry((n) => n + 1) };
}
