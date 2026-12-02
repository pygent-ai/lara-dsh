import assert from "node:assert/strict";
import test from "node:test";

// The module reads the global document; install a minimal fake before import.
// remove() must mirror the real DOM: detach the node from its parent.
function fakeElement() {
  const el = {
    className: "",
    textContent: "",
    listeners: {},
    parent: null,
    removed: false,
    get classList() {
      const self = el;
      return {
        add(...cls) {
          const set = new Set(self.className.split(" ").filter(Boolean));
          for (const c of cls) set.add(c);
          self.className = [...set].join(" ");
        },
        remove(...cls) {
          const set = new Set(self.className.split(" ").filter(Boolean));
          for (const c of cls) set.delete(c);
          self.className = [...set].join(" ");
        },
        contains(cls) {
          return self.className.split(" ").includes(cls);
        },
      };
    },
    append(...children) {
      el.children = [...(el.children ?? []), ...children];
    },
    addEventListener(type, fn) {
      (this.listeners[type] ??= []).push(fn);
    },
    emit(type, event = {}) {
      for (const fn of this.listeners[type] ?? []) fn(event);
    },
    remove() {
      el.removed = true;
      if (el.parent) {
        const ix = el.parent.children.indexOf(el);
        if (ix >= 0) el.parent.children.splice(ix, 1);
        el.parent = null;
      }
    },
  };
  return el;
}

function fakeContainer() {
  const children = [];
  const container = {
    children,
    get firstElementChild() {
      return children[0];
    },
    appendChild(el) {
      children.push(el);
      el.parent = container;
    },
  };
  return container;
}

globalThis.document = { createElement: () => fakeElement() };

const { createToolToasts } = await import("../ui/js/tool_toasts.mjs");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("each call parks a pending chip with a spinner", () => {
  const container = fakeContainer();
  const toasts = createToolToasts(container);
  toasts.call("read");
  toasts.call("bash");
  assert.deepEqual(
    container.children.map((chip) => chip.children[0].textContent),
    ["read", "bash"],
  );
  assert.ok(container.children[0].classList.contains("pending"));
  assert.equal(container.children[0].spin.className, "spin");
  assert.equal(container.children[0].spin.textContent, "");
});

test("a newer call pushes the oldest chip out past three", () => {
  const container = fakeContainer();
  const toasts = createToolToasts(container);
  for (const name of ["read", "bash", "edit", "glob", "grep"]) toasts.call(name);
  assert.equal(container.children.length, 3);
  assert.deepEqual(
    container.children.map((chip) => chip.children[0].textContent),
    ["edit", "glob", "grep"],
  );
});

test("settle lands a green +1 on every pending chip", () => {
  const container = fakeContainer();
  const toasts = createToolToasts(container);
  toasts.call("read");
  toasts.call("bash");
  toasts.settle();
  for (const chip of container.children) {
    assert.ok(chip.classList.contains("done"));
    assert.ok(!chip.classList.contains("pending"));
    assert.equal(chip.spin.className, "plus");
    assert.equal(chip.spin.textContent, "+1");
  }
  toasts.settle(); // idempotent: done chips are left alone
  assert.equal(container.children[0].spin.textContent, "+1");
});

test("settled chip lingers, then floats away on its leave animation", async () => {
  const container = fakeContainer();
  const toasts = createToolToasts(container);
  toasts.call("read");
  toasts.settle();
  await sleep(1000); // > DONE_HOLD_MS
  assert.ok(container.children[0].classList.contains("leaving"));
  // other animations (the enter fade-in) never end a chip's life
  container.children[0].emit("animationend", { animationName: "tool-toast-enter" });
  assert.equal(container.children.length, 1);
  container.children[0].emit("animationend", { animationName: "tool-toast-leave" });
  assert.equal(container.children.length, 0);
});

test("unsettled chips stay parked", () => {
  const container = fakeContainer();
  const toasts = createToolToasts(container);
  toasts.call("bash");
  assert.ok(container.children[0].classList.contains("pending"));
  assert.equal(container.children[0].spin.className, "spin");
});
