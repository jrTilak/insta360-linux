import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  formatLabel,
  preferredFormat,
  type Camera,
  type Format,
  type Patch,
  type Settings,
} from "./model";

function explain(error: unknown) {
  const message = String(error);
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

export function useCamera(camera: Camera | undefined) {
  const [settings, setSettings] = useState<Settings>();
  const [formats, setFormats] = useState<Format[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!!camera);
  const queue = useRef(Promise.resolve());
  const preferredKey = "format:" + camera?.key;
  const [preference, prefer] = useState(() =>
    localStorage.getItem(preferredKey),
  );
  const format = preferredFormat(formats, preference);
  const selectFormat = (f: Format) => {
    prefer(formatLabel(f));
    localStorage.setItem(preferredKey, formatLabel(f));
  };
  const load = useCallback(async () => {
    if (!camera) return;
    setLoading(true);
    try {
      const [state, options] = await Promise.all([
        invoke<Settings>("settings", { id: camera.id, changes: [] }),
        invoke<Format[]>("formats", { id: camera.id }),
      ]);
      setSettings(state);
      setFormats(options);
      setError("");
    } catch (e) {
      setError(explain(e));
    } finally {
      setLoading(false);
    }
  }, [camera]);
  useEffect(() => {
    load();
  }, [load]);

  // Serialize changes, including auto/manual switches and preset recall.
  const change = useCallback(
    (patch: Patch) => {
      if (!camera) return;
      const changes = Object.entries(patch).map(([name, value]) => ({
        name,
        value,
      }));
      queue.current = queue.current.then(async () => {
        try {
          setSettings(
            await invoke<Settings>("settings", { id: camera.id, changes }),
          );
          setError("");
        } catch (e) {
          setError("Could not update camera. " + explain(e));
          // A multi-control operation may have applied only part of the patch.
          try {
            setSettings(
              await invoke<Settings>("settings", {
                id: camera.id,
                changes: [],
              }),
            );
          } catch {}
        }
      });
    },
    [camera],
  );
  // Capture the device's current position, including any tracking movements.
  async function readPosition() {
    await queue.current;
    const fresh = await invoke<Settings>("settings", {
      id: camera?.id,
      changes: [],
    });
    return fresh.controls;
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
        while (!cancelled) {
          const payload = await invoke<ArrayBuffer | number[]>("frame", {
            token,
          });
          if (cancelled) break;
          const bytes = Array.isArray(payload)
            ? new Uint8Array(payload)
            : payload;
          if (!bytes.byteLength) {
            if (++missed > 9)
              throw new Error("No video received. Reconnect the camera.");
            continue;
          }
          missed = 0;
          const next = URL.createObjectURL(
            new Blob([bytes], { type: "image/jpeg" }),
          );
          if (image.current) image.current.src = next;
          if (url) URL.revokeObjectURL(url);
          url = next;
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
