import { chromium } from "playwright-core";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  headless: true,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 770 },
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (e) => {
    if (e.type() === "error") console.error(e.text());
  });
  await page.route("http://localhost/**", (route) =>
    route.fulfill({
      path: resolve(
        "dist",
        "." +
          (new URL(route.request().url()).pathname === "/"
            ? "/index.html"
            : new URL(route.request().url()).pathname),
      ),
    }),
  );
  await page.goto("http://localhost/");
  await page.waitForSelector("h2");
  assert(await page.getByLabel("Zoom in").isDisabled());
  await page.setViewportSize({ width: 820, height: 570 });
  assert(
    await page
      .locator(".pad")
      .evaluate(
        (el) => el.getBoundingClientRect().bottom <= window.innerHeight,
      ),
  );
  await page.getByText("Image", { exact: true }).click();
  await page.getByLabel("Preferences", { exact: true }).click();
  await page.waitForTimeout(260);
  await page.keyboard.press("Escape");
  await page.addInitScript(() => {
    window.isTauri = true;
    const ctrl = (value, min = 0, max = 100, step = 1) => ({
      value,
      min,
      max,
      step,
      default: value,
    });
    const state = {
      controls: {
        pan: ctrl(0, -522000, 522000, 3600),
        tilt: ctrl(0, -324000, 360000, 3600),
        zoom: ctrl(100, 100, 400),
        gain: ctrl(1),
        brightness: ctrl(55),
        contrast: ctrl(44),
        sharpness: ctrl(30),
        saturation: ctrl(30),
        focus: ctrl(5),
        focusAuto: ctrl(1, 0, 1),
        exposure: ctrl(150, 1, 500),
        exposureAuto: ctrl(3, 0, 3),
        temperature: ctrl(3500, 2000, 6500),
        whiteAuto: ctrl(1, 0, 1),
        backlight: ctrl(1, 0, 2),
        flicker: { ...ctrl(1, 0, 2), choices: [1, 2] },
      },
      mode: 0,
      framing: 2,
      target: 0,
      reset: true,
    };
    window.camera = state;
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 720;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#273740";
    ctx.fillRect(0, 0, 1280, 720);
    const jpeg = Uint8Array.from(
      atob(canvas.toDataURL("image/jpeg").split(",")[1]),
      (c) => c.charCodeAt(0),
    ).buffer;
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        if (cmd === "devices")
          return [{ id: "video0", key: "123", name: "Insta360 Link" }];
        if (cmd === "formats")
          return [
            { width: 1280, height: 720, fps: 30 },
            { width: 1920, height: 1080, fps: 60 },
          ];
        if (cmd === "settings") {
          for (let { name, value } of args.changes) {
            if (name in state.controls) state.controls[name].value = value;
            else state[name] = value;
          }
          return structuredClone(state);
        }
        if (cmd === "frame") {
          await new Promise((r) => setTimeout(r, 35));
          return jpeg;
        }
      },
    };
  });
  await page.setViewportSize({ width: 1200, height: 770 });
  await page.reload();
  await page.waitForSelector(".live");
  await page.getByLabel("AI tracking", { exact: true }).click({ force: true });
  await page.waitForTimeout(300);
  await page.waitForFunction(() => window.camera.mode === 1);
  await page.getByText("Group", { exact: true }).click({ force: true });
  await page.getByText("Full body", { exact: true }).click();
  await page.waitForFunction(
    () => window.camera.target === 1 && window.camera.framing === 3,
  );
  await page.getByText("DeskView").click();
  await page.waitForFunction(() => window.camera.mode === 6);
  assert(!(await page.getByLabel("AI tracking", { exact: true }).isChecked()));
  await page.getByText("Normal", { exact: true }).click();
  await page.getByLabel("Zoom in", { exact: true }).click();
  await page.getByText("1.1×", { exact: true }).waitFor();
  await page.getByLabel("Save position 1").click();
  await page.getByLabel("Edit preset 1").click();
  await page.getByText("Rename", { exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Desk");
  await page.getByText("Save", { exact: true }).click();
  await page.waitForTimeout(250);
  await page.getByText("Image", { exact: true }).click();
  await page.waitForTimeout(250);
  await page.getByText("60 Hz", { exact: true }).click();
  await page.waitForFunction(() => window.camera.controls.flicker.value === 2);
  await page.getByLabel("Auto Focus", { exact: true }).click({ force: true });
  await page.waitForFunction(
    () => window.camera.controls.focusAuto.value === 0,
  );
  await page.getByText("Stop preview").click();
  await page.getByText("Preview off", { exact: true }).waitFor();
  await page.reload();
  await page.getByLabel("Recall Desk").click();
  await page.waitForFunction(() => window.camera.controls.zoom.value === 110);
  assert.deepEqual(errors, []);
  console.log("Simulated control tests passed");
} finally {
  await browser.close();
}
