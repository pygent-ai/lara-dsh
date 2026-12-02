// 气泡内容可能高过窗口：窗口随内容向上长高，底边（兔兔脚下）钉在屏幕
// 原地；气泡收起后缩回用户设定的尺寸。所有尺寸/位置都是物理像素，CSS
// 高度经 scaleFactor 换算。手动 resize 始终有效：自动改动记录自己设置的
// 高度，onResized 里同高度的回报不算用户操作。
export function createWindowFitter({
  win,
  measureNeededCss,
  canShrink,
  PhysicalSize,
  PhysicalPosition,
  fitDelayMs = 80,
  shrinkDelayMs = 400,
}) {
  let userSize = null; // 用户手上的窗口尺寸（物理像素），启动时捕获
  let autoHeight = null; // 最近一次自动 setSize 的高度，用于识别自己的事件
  let autoAt = 0;
  let fitTimer = null;
  let shrinkTimer = null;
  let chain = Promise.resolve();

  win.onResized(({ payload }) => {
    if (autoHeight !== null && payload.height === autoHeight && Date.now() - autoAt < 1500) {
      return;
    }
    userSize = payload;
  });

  // 高度变化量全部加到顶边：窗口向上长/缩，兔兔在屏幕上原地不动。
  const keepBottom = (pos, oldHeight, newHeight) =>
    new PhysicalPosition(pos.x, pos.y + oldHeight - newHeight);

  // setSize + setPosition 非原子，串行排队避免两次 fit 交错读改写。
  const enqueue = (job) => {
    chain = chain.then(job).catch((error) => console.error("window fit failed:", error));
  };

  const grow = async (neededCss) => {
    const [size, pos, scale, monitor] = await Promise.all([
      win.outerSize(),
      win.outerPosition(),
      win.scaleFactor(),
      win.currentMonitor(),
    ]);
    let needed = Math.ceil(neededCss * scale);
    // 屏幕装不下时封顶；再长的部分裁在窗口上边缘（完整内容看聊天面板）。
    const monitorHeight = monitor?.size.height;
    if (monitorHeight) needed = Math.min(needed, monitorHeight);
    if (needed <= size.height) return;
    autoHeight = needed;
    autoAt = Date.now();
    await win.setSize(new PhysicalSize(size.width, needed));
    await win.setPosition(keepBottom(pos, size.height, needed));
  };

  const shrink = async () => {
    if (!userSize || !canShrink()) return;
    const [size, pos, scale, neededCss] = await Promise.all([
      win.outerSize(),
      win.outerPosition(),
      win.scaleFactor(),
      Promise.resolve(measureNeededCss()),
    ]);
    // 面板开着等内容态不明时不缩；用户的窗口装不下当前内容（输入条挂着
    // 待回复等）也保持现状。
    if (neededCss === null) return;
    const target = Math.max(userSize.height, Math.ceil(neededCss * scale));
    if (target >= size.height) return;
    autoHeight = target;
    autoAt = Date.now();
    await win.setSize(new PhysicalSize(size.width, target));
    await win.setPosition(keepBottom(pos, size.height, target));
  };

  return {
    captureUserSize() {
      return win
        .outerSize()
        .then((size) => {
          userSize = size;
        })
        .catch((error) => console.error("window fit failed:", error));
    },
    // 内容变化（流式追加、换场、待回复出现）后调用；防抖合并流式增量。
    scheduleFit() {
      clearTimeout(fitTimer);
      fitTimer = setTimeout(() => {
        fitTimer = null;
        const needed = measureNeededCss();
        if (needed === null) return;
        enqueue(() => grow(needed));
      }, fitDelayMs);
    },
    // 气泡收起后调用；延迟触发给 FIFO 换场留出重新 show 的时间。
    scheduleShrink() {
      clearTimeout(shrinkTimer);
      shrinkTimer = setTimeout(() => {
        shrinkTimer = null;
        enqueue(shrink);
      }, shrinkDelayMs);
    },
  };
}
