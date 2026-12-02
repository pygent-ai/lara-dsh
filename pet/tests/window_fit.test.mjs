import assert from "node:assert/strict";
import test from "node:test";

import { createWindowFitter } from "../ui/js/window_fit.mjs";

const tick = (ms = 25) => new Promise((resolve) => setTimeout(resolve, ms));

class PhysicalSize {
  constructor(width, height) {
    this.width = width;
    this.height = height;
  }
}

class PhysicalPosition {
  constructor(x, y) {
    this.x = x;
    this.y = y;
  }
}

// 300x400 CSS 逻辑窗口在 2x 缩放下 = 600x800 物理像素。
function mockWin({ width = 600, height = 800, scale = 2, x = 100, y = 500, monitorHeight = null } = {}) {
  const state = { size: { width, height }, pos: { x, y }, calls: [], resizers: [] };
  const fire = (payload) => {
    state.size = { ...payload }; // 真实的手动 resize 会改窗口本身
    for (const fn of state.resizers) fn({ payload: { ...payload } });
  };
  const win = {
    async outerSize() {
      return { ...state.size };
    },
    async outerPosition() {
      return { ...state.pos };
    },
    async scaleFactor() {
      return scale;
    },
    async currentMonitor() {
      return monitorHeight === null ? null : { size: { width: 1200, height: monitorHeight } };
    },
    async setSize(size) {
      state.size = { width: size.width, height: size.height };
      state.calls.push({ op: "setSize", ...state.size });
      fire({ ...state.size });
    },
    async setPosition(pos) {
      state.pos = { x: pos.x, y: pos.y };
      state.calls.push({ op: "setPosition", ...state.pos });
    },
    onResized(fn) {
      state.resizers.push(fn);
      return () => {};
    },
  };
  return { win, state, fire };
}

const makeFitter = (mock, { measureNeededCss, canShrink }) =>
  createWindowFitter({
    win: mock.win,
    measureNeededCss,
    canShrink,
    PhysicalSize,
    PhysicalPosition,
    fitDelayMs: 5,
    shrinkDelayMs: 5,
  });

test("fit grows the window upward and pins the bottom edge", async () => {
  const mock = mockWin(); // 800 物理高 = 400 CSS
  const fitter = makeFitter(mock, { measureNeededCss: () => 480, canShrink: () => false });
  await fitter.captureUserSize();

  fitter.scheduleFit();
  await tick();

  // 480 CSS * 2 = 960 物理；顶边上移 960 - 800 = 160，底边不动。
  assert.deepEqual(mock.state.calls, [
    { op: "setSize", width: 600, height: 960 },
    { op: "setPosition", x: 100, y: 340 },
  ]);
});

test("fit does nothing when the content already fits", async () => {
  const mock = mockWin();
  const fitter = makeFitter(mock, { measureNeededCss: () => 300, canShrink: () => false });
  await fitter.captureUserSize();

  fitter.scheduleFit();
  await tick();

  assert.deepEqual(mock.state.calls, []);
});

test("fit clamps at the monitor height and clips the rest", async () => {
  const mock = mockWin({ monitorHeight: 2160 });
  const fitter = makeFitter(mock, { measureNeededCss: () => 2000, canShrink: () => false });
  await fitter.captureUserSize();

  fitter.scheduleFit();
  await tick();

  assert.deepEqual(mock.state.calls, [
    { op: "setSize", width: 600, height: 2160 },
    { op: "setPosition", x: 100, y: -860 },
  ]);
});

test("streaming bursts coalesce into one fit", async () => {
  const mock = mockWin();
  const fitter = makeFitter(mock, { measureNeededCss: () => 480, canShrink: () => false });
  await fitter.captureUserSize();

  fitter.scheduleFit();
  fitter.scheduleFit();
  fitter.scheduleFit();
  await tick();

  assert.equal(mock.state.calls.filter((c) => c.op === "setSize").length, 1);
});

test("shrink restores the user size, bottom edge pinned", async () => {
  const mock = mockWin();
  let needed = 480;
  const fitter = makeFitter(mock, {
    measureNeededCss: () => needed,
    canShrink: () => true,
  });
  await fitter.captureUserSize();

  fitter.scheduleFit();
  await tick();
  needed = 300; // 气泡收起后栈里只剩输入条
  fitter.scheduleShrink();
  await tick();

  // 960 缩回 800，顶边回到 500。
  assert.deepEqual(mock.state.calls.slice(-2), [
    { op: "setSize", width: 600, height: 800 },
    { op: "setPosition", x: 100, y: 500 },
  ]);
});

test("shrink is skipped while the bubble is visible (FIFO advance)", async () => {
  const mock = mockWin();
  const fitter = makeFitter(mock, { measureNeededCss: () => 480, canShrink: () => false });
  await fitter.captureUserSize();

  fitter.scheduleShrink();
  await tick();

  assert.deepEqual(mock.state.calls, []);
});

test("shrink keeps enough room for content taller than the user size", async () => {
  const mock = mockWin();
  const fitter = makeFitter(mock, { measureNeededCss: () => 500, canShrink: () => true });
  await fitter.captureUserSize();

  fitter.scheduleShrink();
  await tick();

  // 用户只有 800 物理，内容要 1000：不缩，保持能装下内容的现状。
  assert.deepEqual(mock.state.calls, []);
});

test("shrink does nothing with the panel open (content height unknown)", async () => {
  const mock = mockWin();
  const fitter = makeFitter(mock, {
    measureNeededCss: () => null,
    canShrink: () => true,
  });
  await fitter.captureUserSize();

  fitter.scheduleShrink();
  await tick();

  assert.deepEqual(mock.state.calls, []);
});

test("manual resize updates the user size; the fitter's own does not", async () => {
  const mock = mockWin();
  let needed = 600;
  const fitter = makeFitter(mock, { measureNeededCss: () => needed, canShrink: () => true });
  await fitter.captureUserSize();

  mock.fire({ width: 600, height: 1000 }); // 用户把窗口拖高到 1000
  fitter.scheduleFit(); // 内容变长，fit 长到 1200
  await tick();
  assert.deepEqual(mock.state.calls, [
    { op: "setSize", width: 600, height: 1200 },
    { op: "setPosition", x: 100, y: 300 },
  ]);

  needed = 300; // 气泡收起
  fitter.scheduleShrink();
  await tick();
  // 缩回用户拖出来的 1000，而不是启动时的 800；fit 自己那 1200 不算数。
  assert.deepEqual(mock.state.calls.slice(-2), [
    { op: "setSize", width: 600, height: 1000 },
    { op: "setPosition", x: 100, y: 500 },
  ]);
});
