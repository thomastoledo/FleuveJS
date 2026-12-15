import { OnError, Subscription } from "../../models/subscription";
import { Observable } from "../../observable/observable";

type Source<T> = Pick<Observable<T>, "subscribe">;
export type DomChild = Node | string | number;

export interface DomScope {
  element<K extends keyof HTMLElementTagNameMap>(
    tag: K, ...children: DomChild[]
  ): HTMLElementTagNameMap[K];
  text<T>(source: Source<T>, format?: (value: T) => string): Text;
  bind<T>(
    source: Source<T>, update: (value: T) => void, error?: OnError
  ): Subscription;
  on<K extends keyof HTMLElementEventMap>(
    target: HTMLElement, type: K, listener: (event: HTMLElementEventMap[K]) => void
  ): void;
  cleanup(dispose: () => void): void;
}

export interface MountOptions {
  /** Render into the host's open shadow root, creating it when needed. */
  shadow?: boolean;
}

export interface MountedView {
  readonly closed: boolean;
  unmount(): void;
}

/** Render once; only the DOM bindings subscribed by the view update afterward. */
export function mount(
  host: Element,
  render: (scope: DomScope) => Node | readonly Node[],
  options: MountOptions = {}
): MountedView {
  const cleanups: Array<() => void> = [];
  const owned: Node[] = [];
  let target: Element | ShadowRoot = host;
  const document = host.ownerDocument;
  const lifetime = new Subscription(() => {
    let firstError: { value: unknown } | undefined;
    while (cleanups.length) {
      try {
        cleanups.pop()!();
      } catch (error) {
        if (!firstError) firstError = { value: error };
      }
    }
    for (const node of owned) {
      if (node.parentNode === target) target.removeChild(node);
    }
    owned.length = 0;
    if (firstError) throw firstError.value;
  });

  function cleanup(dispose: () => void): void {
    if (lifetime.closed) dispose();
    else cleanups.push(dispose);
  }

  function ensureOpen(): void {
    if (lifetime.closed) throw new Error("Cannot add bindings to an unmounted view");
  }

  function bind<T>(
    source: Source<T>, update: (value: T) => void, error?: OnError
  ): Subscription {
    ensureOpen();
    const subscription = source.subscribe({
      next: (value) => { if (!lifetime.closed) update(value); },
      error: error && ((failure) => { if (!lifetime.closed) error(failure); }),
    });
    cleanup(() => subscription.unsubscribe());
    return subscription;
  }

  const scope: DomScope = {
    element(tag, ...children) {
      const node = document.createElement(tag);
      for (const child of children) {
        if (typeof child === "object" && child.isConnected) {
          throw new Error("Cannot move a connected child into a view");
        }
        node.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));
      }
      return node;
    },
    text<T>(source: Source<T>, format = (value: T) => value == null ? "" : String(value)) {
      const node = document.createTextNode("");
      bind(source, (value) => {
        const rendered = format(value);
        if (node.data !== rendered) node.data = rendered;
      });
      return node;
    },
    bind,
    on<K extends keyof HTMLElementEventMap>(
      node: HTMLElement, type: K, listener: (event: HTMLElementEventMap[K]) => void
    ) {
      ensureOpen();
      node.addEventListener(type, listener);
      cleanup(() => node.removeEventListener(type, listener));
    },
    cleanup,
  };

  try {
    const rendered = render(scope);
    const roots: readonly Node[] = Array.isArray(rendered) ? rendered : [rendered as Node];
    // A fragment disappears on append; remember its individual children instead.
    const nodes: Node[] = [];
    for (const root of roots) {
      if (root.nodeType === 11) nodes.push(...Array.from(root.childNodes));
      else nodes.push(root);
    }
    if (nodes.some((node) => node.isConnected || (node.parentNode && node.parentNode.nodeType !== 11))) {
      throw new Error("A mounted view must return detached nodes");
    }
    if (options.shadow) target = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    for (const node of nodes) {
      target.appendChild(node);
      owned.push(node);
    }
  } catch (error) {
    try { lifetime.unsubscribe(); } catch { /* Preserve the original mount error. */ }
    throw error;
  }

  return {
    get closed() { return lifetime.closed; },
    unmount() { lifetime.unsubscribe(); },
  };
}
