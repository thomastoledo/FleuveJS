import { DomScope, mount, mutable, of, switchTask } from "../../index";
import { Subscription } from "../../models/subscription";

describe("mount", () => {
  let host: HTMLDivElement;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
  });
  afterEach(() => host.remove());

  it("only updates the bound text, preserving input identity, contents and focus", () => {
    const count = mutable(0);
    const render = jest.fn((ui: DomScope) => ui.element("section", ui.element("input"), ui.text(count)));
    const view = mount(host, render);
    const input = host.querySelector("input")!;
    input.focus();
    input.value = "draft";
    const text = host.querySelector("section")!.lastChild;
    count.next(5);
    expect(host.querySelector("section")!.textContent).toBe("5");
    expect(host.querySelector("section")!.lastChild).toBe(text);
    expect(host.querySelector("input")).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("draft");
    expect(render).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it("handles user strings as text and leaves existing host content alone", () => {
    const original = host.appendChild(document.createElement("p"));
    const text = mutable<string | null>(null);
    const view = mount(host, (ui) => ui.element("section", "<strong>literal</strong>", 42, ui.text(text)));
    expect(host.lastChild!.textContent).toBe("<strong>literal</strong>42");
    text.next("<img src=oops>");
    expect(host.lastChild!.textContent).toBe("<strong>literal</strong>42<img src=oops>");
    expect(host.querySelector("img")).toBeNull();
    view.unmount();
    expect(host.childNodes).toHaveLength(1);
    expect(host.firstChild).toBe(original);
  });

  it("removes click listeners, disposes bindings and unmounts only once", () => {
    const state = mutable(0);
    const click = jest.fn(() => state.next(2));
    const dispose = jest.fn();
    const view = mount(host, (ui) => {
      const button = ui.element("button", ui.text(state, (value) => "Count: " + value));
      ui.on(button, "click", click);
      ui.cleanup(dispose);
      return button;
    });
    const button = host.querySelector("button")!;
    button.click();
    expect(button.textContent).toBe("Count: 2");
    view.unmount();
    view.unmount();
    expect(view.closed).toBe(true);
    button.click();
    state.next(3);
    expect(button.textContent).toBe("Count: 2");
    expect(click).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("isolates shadow content per host and reuses an existing open root", () => {
    const anotherHost = host.appendChild(document.createElement("div"));
    const existing = host.attachShadow({ mode: "open" });
    const original = existing.appendChild(document.createElement("span"));
    const first = mount(host, (ui) => ui.element("p", "one"), { shadow: true });
    const second = mount(anotherHost, (ui) => ui.element("p", "two"), { shadow: true });
    expect(host.shadowRoot).toBe(existing);
    expect(host.querySelector("p")).toBeNull();
    expect(existing.querySelector("p")!.textContent).toBe("one");
    expect(anotherHost.shadowRoot!.querySelector("p")!.textContent).toBe("two");
    first.unmount();
    expect(existing.childNodes).toHaveLength(1);
    expect(existing.firstChild).toBe(original);
    second.unmount();
    expect(anotherHost.shadowRoot!.textContent).toBe("");
  });

  it("binds arbitrary DOM properties and accepts multiple roots and fragments", () => {
    const state = mutable(true);
    const text = document.createTextNode("footer");
    const frag = document.createDocumentFragment();
    frag.appendChild(text);
    const view = mount(host, (ui) => {
      const button = ui.element("button", "Save");
      ui.bind(state, (disabled) => { button.disabled = disabled; });
      return [button, frag];
    });
    const button = host.querySelector("button")!;
    expect(button.disabled).toBe(true);
    expect(host.lastChild).toBe(text);
    state.next(false);
    expect(button.disabled).toBe(false);
    view.unmount();
    expect(host.childNodes).toHaveLength(0);
  });

  it("does not remove existing nodes on a failed mount", () => {
    const existing = host.appendChild(document.createElement("span"));
    const cleanup = jest.fn();
    expect(() => mount(host, (ui) => { ui.cleanup(cleanup); return existing; }))
      .toThrow("detached");
    expect(() => mount(host, (ui) => ui.element("div", existing))).toThrow("connected");
    expect(existing.parentNode).toBe(host);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("rolls back partial attachment and preserves the original mount failure", () => {
    const dispose = jest.fn(() => { throw new Error("cleanup failed"); });
    const node = document.createElement("span");
    expect(() => mount(host, (ui) => { ui.cleanup(dispose); return [node, document]; }))
      .toThrow();
    expect(host.childNodes).toHaveLength(0);
    expect(dispose).toHaveBeenCalledTimes(1);
    const failure = new Error("render failed");
    expect(() => mount(host, (ui) => {
      ui.cleanup(dispose);
      throw failure;
    })).toThrow(failure);
  });

  it("runs remaining cleanups even when one fails and handles late cleanup registration", () => {
    let scope!: DomScope;
    const complete = jest.fn();
    const failure = new Error("dispose failed");
    const view = mount(host, (ui) => {
      scope = ui;
      ui.cleanup(complete);
      ui.cleanup(() => { throw failure; });
      return ui.element("p");
    });
    expect(() => view.unmount()).toThrow(failure);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(host.childNodes).toHaveLength(0);
    expect(() => scope.text(of(1))).toThrow("unmounted");
    expect(() => scope.on(host, "click", () => {})).toThrow("unmounted");
    scope.cleanup(complete);
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it("aborts pending work when the component unmounts", async () => {
    const input = mutable("one");
    let signal: AbortSignal | undefined;
    let resolve!: (value: string) => void;
    const stream = switchTask((_: string, current) => {
      signal = current;
      return new Promise<string>((done) => { resolve = done; });
    })(input);
    const next = jest.fn();
    const view = mount(host, (ui) => {
      ui.bind(stream, next);
      return ui.element("output");
    });
    view.unmount();
    expect(signal!.aborted).toBe(true);
    resolve("late");
    await Promise.resolve();
    expect(next).not.toHaveBeenCalled();
  });

  it("forwards a binding error while mounted but suppresses any late callback", () => {
    let emit!: (failure: Error) => void;
    const error = jest.fn();
    const failure = new Error("stream failed");
    const view = mount(host, (ui) => {
      ui.bind<string>({ subscribe(observer) {
        if (typeof observer !== "function") emit = observer!.error!;
        return new Subscription();
      }}, () => {}, error);
      return ui.element("p");
    });
    emit(failure);
    view.unmount();
    emit(failure);
    expect(error.mock.calls).toEqual([[failure]]);
  });
});
