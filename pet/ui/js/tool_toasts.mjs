// Tool-call toasts: every committed tool call pops a chip with the tool's
// name that parks on the pet with a small spinner while the tool runs; when
// the batch is done (tools_done / turn end) a green "+1" lands next to the
// name, the chip holds a moment longer, then floats up and fades away. At
// most MAX_VISIBLE chips stack at once — a newer call pushes the oldest out
// immediately.
const MAX_VISIBLE = 3;
const DONE_HOLD_MS = 900; // the success mark lingers before the chip floats away
const LEAVE_ANIMATION = "tool-toast-leave";

export function createToolToasts(container) {
  const makeChip = (name) => {
    const chip = document.createElement("div");
    chip.className = "tool-toast pending";
    chip.addEventListener("animationend", (e) => {
      // Enter/leave both animate the chip; only the leave ends its life.
      if (e.animationName !== LEAVE_ANIMATION) return;
      chip.remove();
    });
    const label = document.createElement("span");
    label.textContent = name;
    const spin = document.createElement("i");
    spin.className = "spin";
    chip.append(label, spin);
    chip.spin = spin; // kept for settle(); datasets hold strings only
    return chip;
  };

  const settleChip = (chip) => {
    if (!chip.classList.contains("pending")) return;
    chip.classList.remove("pending");
    chip.classList.add("done");
    chip.spin.className = "plus";
    chip.spin.textContent = "+1";
    setTimeout(() => chip.classList.add("leaving"), DONE_HOLD_MS);
  };

  return {
    call(name) {
      while (container.children.length >= MAX_VISIBLE) {
        container.firstElementChild.remove();
      }
      container.appendChild(makeChip(name));
    },
    // The previous tool batch finished: check every chip still pending.
    settle() {
      for (const chip of [...container.children]) settleChip(chip);
    },
  };
}
