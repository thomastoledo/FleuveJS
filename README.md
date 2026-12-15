# FleuveJS

**Small reactive streams for browser apps.** Turn values, function calls and user events into streams. Compose synchronous transforms and cancellable work with one `pipe()`. Bind the result to the native DOM or save it in browser storage.

FleuveJS is not a drop-in RxJS replacement or a full UI framework. There is no virtual DOM, template compiler, router or SSR renderer. The useful unit is a small flow you can follow from input to output.

- [Try the current branch](#try-the-current-branch)
- [Streams and subscriptions](#streams-and-subscriptions)
- [Compose with one pipe](#compose-with-one-pipe)
- [Functions and methods](#functions-and-methods)
- [Browser storage](#browser-storage)
- [Reactive DOM and Shadow DOM](#reactive-dom-and-shadow-dom)
- [Complete example: offline notes](#complete-example-offline-notes)
- [Operator reference](#operator-reference)
- [Development and limitations](#development-and-limitations)

## Try the current branch

The features described here are on the `feature/unified-pipe` development branch, not in the currently published npm release. For the examples below, use the browser ES module included in the repository. You don't need npm or a build step to run it.

```sh
git clone --branch feature/unified-pipe https://github.com/thomastoledo/FleuveJS.git
cd FleuveJS
python3 -m http.server 8000
```

Save the following as `demo.html` at the repository root and go to <http://localhost:8000/demo.html>:

```html
<!doctype html>
<html lang="en">
  <meta charset="utf-8">
  <title>Try FleuveJS</title>
  <div id="app"></div>
  <script type="module">
    import { mount, mutable } from "./bundle/observable.bundle.js";

    const count = mutable(0);
    let value = 0;

    const view = mount(document.querySelector("#app"), ui => {
      const button = ui.element("button", "Count: ", ui.text(count));
      ui.on(button, "click", () => count.next(++value));
      return button;
    }, { shadow: true });

    window.addEventListener("pagehide", event => {
      if (!event.persisted) view.unmount();
    });
  </script>
</html>
```

The counter changes one text node. The button and its event listener do not get replaced. The remaining JavaScript examples use the same local bundle unless specified otherwise.

## Streams and subscriptions

- `of(a, b, c)` creates a finite sequence. `from([a, b, c])` is the array form. Each subscriber receives the values synchronously and then completes.
- `mutable(...initialValues)` is a live source. It replays the current batch to a new subscriber, then delivers future calls to `.next(...values)`. Each `.next()` replaces the batch; this is **not** a history buffer. Call `.close()` to complete the source.
- `fork(source, ...operators)` derives a live branch with synchronous operators. Call `.close()` on the fork when you own its lifetime; that detaches it without closing the source.

```js
import { from, mutable, fork, filter } from "./bundle/observable.bundle.js";

from(["a", "b"]).subscribe({
  next: console.log,             // a, b
  complete: () => console.log("done"),
});

const scores = mutable(5);
const highScores = fork(scores, filter(n => n >= 10));
const first = highScores.subscribe(n => console.log("first", n));
const second = highScores.subscribe(n => console.log("second", n));

scores.next(10);                 // first 10, second 10
first.unsubscribe();
scores.next(12);                 // second 12
second.unsubscribe();
highScores.close();             // scores is still open
scores.close();
```

`.subscribe(fn)` is shorthand for `.subscribe({ next: fn })`. An observer can also provide `error` and `complete`. The returned subscription has a `closed` flag and an idempotent `unsubscribe()`. Unsubscribing one observer doesn't close the source and does **not** call that observer's `complete`.

## Compose with one pipe

Put operators in the order you want values to flow. No need to switch to a different call shape for async work.

```js
import { of, map, filter } from "./bundle/observable.bundle.js";

of(1, 2, 3, 4)
  .pipe(filter(n => n % 2 === 0), map(n => n * 10))
  .subscribe(console.log); // 20, 40
```

| What you want | Use | When a new input arrives |
| --- | --- | --- |
| Transform one value | `map(fn)` | Computes a new value synchronously |
| Keep only the latest asynchronous task | `switchTask(task)` | Signals cancellation to the old task and ignores its stale values/errors |
| Serialize writes without a growing queue | `exhaustLatest(task)` | Lets the active task finish, keeping only the newest waiting input |

### Search: cancel obsolete requests

This recipe assumes your app serves `GET /api/search?q=…` and returns a JSON array. For an example that doesn't need a backend, use the counter or the offline notes app.

```js
import { mutable, map, filter, switchTask } from "./bundle/observable.bundle.js";

const queries = mutable();
const counts = queries.pipe(
  map(query => query.trim()),
  filter(query => query.length >= 2),
  switchTask(async (query, signal) => {
    const response = await fetch("/api/search?q=" + encodeURIComponent(query), { signal });
    if (!response.ok) throw new Error("Search failed: " + response.status);
    return response.json();
  }),
  map(items => items.length)
);

const search = counts.subscribe({ next: console.log, error: console.error });
queries.next("ca");
queries.next("cat");             // cancels the "ca" request when it is still pending
// When leaving the screen: search.unsubscribe();
```

Cancellation is cooperative: pass the signal to the underlying operation to stop its work. A task that ignores the signal may still run, but cannot publish an obsolete result. A current task error ends that subscription. If you want to show a recoverable error and keep listening, catch it inside the task and return a status value instead. This example filters short inputs upstream, so a short input alone doesn't cancel a task that already started.

### Autosave: write A, then D

```js
import { mutable, exhaustLatest } from "./bundle/observable.bundle.js";

const drafts = mutable();
const saving = drafts.pipe(exhaustLatest((draft) => {
  localStorage.setItem("fleuve-draft", draft);
  return draft;
})).subscribe({ next: draft => console.log("Saved:", draft), error: console.error });

drafts.next("A", "B", "C", "D"); // Saves A and D for this synchronous burst.
drafts.close();                 // Lets any started/latest waiting task finish.
// saving.unsubscribe() would instead discard pending work.
```

Neither operator starts work until subscribed. Each subscription owns its own task(s); two subscriptions may execute the same write twice. On normal source completion both operators wait for the active task, and `exhaustLatest` drains the latest waiting input. On unsubscribe, queued input is dropped and active work receives the abort signal. A committed write is not rolled back.

**Compatibility:** existing `switchTask(run)(source)` and `exhaustLatest(run)(source)` calls still work. Synchronous-only `mutable.pipe(...)` retains its existing snapshot behavior; use `fork(mutableSource, ...operators)` for a live synchronous derivation. A **mixed** pipe with an async task operator stays connected to the live source. If TypeScript can't infer a later task's input, annotate its callback (for example `switchTask((query: string, signal) => ...)`). For long chains, split the chain at an already-live result if you need stronger type inference.

## Functions and methods

Use `fromFunction(fn)` for a standalone function, or `observeMethod(receiver, receiver.method)` if it needs its original `this`. The returned wrapper remains callable, returns what the original returns, and exposes `.subscribe()`, `.pipe()` and `.asObservable()`.

```js
import { fromFunction, observeMethod, fork, map } from "./bundle/observable.bundle.js";

const double = fromFunction(n => n * 2);
const doubled = double.subscribe(console.log);
double(4);                      // returns and emits 8

const editor = { prefix: "Draft: ", format(text) { return this.prefix + text.trim(); } };
const format = observeMethod(editor, editor.format);
const formatted = fork(format.asObservable(), map(text => text.length));
const lengths = formatted.subscribe(console.log);
format(" chapter ");            // returns "Draft: chapter"; the observer prints 14
editor.format("direct call");    // calling the original is not observed
lengths.unsubscribe();
formatted.close();
doubled.unsubscribe();
```

The wrapper does not replace the original method. A method returning a Promise still returns and emits that Promise, not its resolved value. Use a task such as `switchTask(promise => promise)` to observe its result; this can't retroactively make the original Promise's work cancellable.

## Browser storage

Both storage adapters expose the same small interface:

| Member | Behavior |
| --- | --- |
| `read()` | Read without emitting |
| `refresh()` | Read and emit the current value |
| `set(value)` | Persist, then emit the stored value |
| `remove()` | Delete, then emit the missing value |
| `changes` | Observable of successful changes through this adapter and explicit refreshes |

`localStorageValue(key, storage?)` is synchronous and stores strings, with `null` for a missing key. Pass a compatible backend for tests or customization. The adapter does not read storage during construction.

```js
import { localStorageValue } from "./bundle/observable.bundle.js";

const theme = localStorageValue("theme");
const listener = theme.changes.subscribe(console.log);
theme.refresh();                // "dark", "light", or null
theme.set("dark");               // publishes "dark" after setItem succeeds
theme.remove();                  // publishes null
listener.unsubscribe();
```

`indexedDBValue(db, storeName, key)` is asynchronous, supports structured-cloneable values, and returns `undefined` for a missing key. Supply an **already open** database with an **out-of-line key** store (created without a `keyPath`). FleuveJS does not handle database creation, migrations or closing. Each method accepts an optional `AbortSignal` (for `set`, pass it after the value). Changes emit after transaction commit, not just request success. A pending transaction can be aborted, but a committed write cannot be undone.

`changes` is not a cross-tab listener and does not intercept external writes, even through a different adapter for the same key. Call `refresh()` if you want to publish the current value after an outside change.

## Reactive DOM and Shadow DOM

`mount(host, render, options?)` runs `render` once. Return a detached node, several detached nodes, or a `DocumentFragment`. The view attaches its nodes and owns its listeners, bindings and cleanup functions.

| Helper from `ui` | Use |
| --- | --- |
| `element(tag, ...children)` | Create an HTML element with native nodes, strings or numbers as children |
| `text(source, format?)` | Bind one text node. Strings are plain text, never HTML |
| `bind(source, update, error?)` | Update a property or run a custom DOM binding, e.g. `button.disabled = value` |
| `on(element, event, fn)` | Register a DOM listener that will be removed on unmount |
| `cleanup(fn)` | Register disposal of a resource you own |

Without options, mount uses the regular DOM. `{ shadow: true }` uses or creates an **open Shadow DOM** root. It scopes component CSS; it is not a virtual copy of the DOM. Keep static markup in the render function and put state changes in individual bindings. Updating a label won't replace the input next to it, so it doesn't steal focus.

Call `view.unmount()` explicitly when leaving the screen. It is safe to call twice. It unsubscribes bindings, removes owned listeners, calls cleanup functions and removes only the view's own root nodes. It does not remove existing siblings or the shadow root itself. Use cleanup for resources created outside the helpers, such as a database connection. Removing the host by hand does not call `unmount()`.

## Complete example: offline notes

Save this as `notes.html` next to `demo.html` and open <http://localhost:8000/notes.html>. It needs IndexedDB but no API server. Type quickly, watch the status settle, then reload after “Saved” to see the last note. Try another tab to see that cross-tab synchronization is not automatic.

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Offline notes with FleuveJS</title>
<div id="app"></div>
<script type="module">
  import {
    exhaustLatest, indexedDBValue, mount, mutable,
  } from "./bundle/observable.bundle.js";

  const host = document.querySelector("#app");
  const openNotes = () => new Promise((resolve, reject) => {
    const request = indexedDB.open("fleuve-notes-demo", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("notes");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  async function start() {
    const db = await openNotes();
    try {
      const record = indexedDBValue(db, "notes", "current");
      const initial = await record.read() ?? "";
      const edits = mutable();                        // no write on subscribe
      const status = mutable("Ready");
      const saved = edits.pipe(exhaustLatest(async (text, signal) => {
        status.next("Saving…");
        try {
          await record.set(text, signal);
          return { ok: true };
        } catch (error) {
          if (signal.aborted) throw error;
          return { ok: false };                       // keep listening after a failed save
        }
      }));

      const view = mount(host, ui => {
        const input = ui.element("textarea");
        input.setAttribute("aria-label", "Note");
        input.value = initial;
        const feedback = ui.element("p", ui.text(status));
        feedback.setAttribute("role", "status");

        ui.cleanup(() => db.close());
        ui.on(input, "input", () => edits.next(input.value));
        ui.bind(saved, result => status.next(result.ok ? "Saved" : "Save failed"));

        return ui.element("section", ui.element("h1", "Offline note"), input, feedback);
      }, { shadow: true });

      window.addEventListener("pagehide", event => {
        if (!event.persisted) view.unmount();
      });
    } catch (error) {
      db.close();
      throw error;
    }
  }

  start().catch(error => {
    host.textContent = "Could not open notes: " + error.message;
  });
</script>
</html>
```

The textarea is created once. Its events feed a live stream, `exhaustLatest` prevents overlapping writes per subscription, and the last waiting note is saved after the active write. The status has its own text binding, so the textarea stays put. Closing the view stops its subscription and can drop a queued or still-uncommitted edit: wait for “Saved” before leaving if you need confirmation. This example uses one save subscription and one IndexedDB key.

## Operator reference

These are the public value operators exported by the bundle:

| Operator | Behavior |
| --- | --- |
| `map(fn)` | Project each value |
| `filter(fn)` | Keep matching values |
| `tap(fn)` | Run a side effect while passing the value on |
| `take(n)` | Accept the first `n` values |
| `nth(n)` | Select the 1-based `n`th value |
| `once(predicate?)` | Select the first value, or the first matching value |
| `until(predicate)` | Stop before the first matching value |
| `asLongAs(predicate)` | Stop before the first non-matching value |
| `ifElse(predicate, whenTrue, whenFalse?)` | Legacy operator-list branch; it consumes the first operation of the selected array. Prefer `map(x => predicate(x) ? a(x) : b(x))` for repeatable value branching. |
| `switchMap(fn)` | Legacy synchronous projection to another FleuveJS observable's last available value. It is **not** async RxJS-style switching; use `switchTask` for cancellable async work. |

Create a fresh `take`, `nth`, `once`, `until` or `asLongAs` instance for independent pipelines: these operators hold internal state. Don't assume every legacy operator resets its state per subscription. The two task operators manage their queue and cancellation **per subscription**.

### Other useful entry points

- `preProcess(...operators)` creates a mutable source that runs synchronous preprocessing on each incoming batch. `mutableSource.compile(...operators)` transforms and emits the source's current batch in place. Async task operators belong in `pipe`, not in `compile` or `preProcess`.
- `http.get`, `http.post`, `http.put` and `http.delete` wrap browser `fetch`. Pass `RequestInit` options plus `type: "json" | "text" | "blob"` (default: JSON). Choose text for an empty response body. These helpers start immediately; unsubscribing suppresses notification rather than aborting the request. Pass a signal explicitly if you own the abort controller, or use `switchTask` with plain `fetch`.

```js
import { http } from "./bundle/observable.bundle.js";

// Serve an about.txt next to your HTML page.
const controller = new AbortController();
const request = http.get("./about.txt", { type: "text", signal: controller.signal });
const reading = request.subscribe({ next: console.log, error: console.error });
// If you leave before it finishes:
reading.unsubscribe();
controller.abort();
```

## Development and limitations

```sh
npm ci
npm test -- --runInBand
npm run build
```

The current source is TypeScript. The build generates JavaScript and declarations under `build/` plus the browser ES module under `bundle/`. After changing the public API, regenerate the compiled outputs along with the tests and documentation. Jest checks branches, functions and lines against the configured 90% gates.

The browser ESM bundle is the supported path for these examples. The legacy package entry isn't reliable when imported directly by Node without a bundler. Features use native browser APIs such as `AbortController`, Shadow DOM or IndexedDB where relevant. There is no automatic IndexedDB schema management, cross-tab state synchronization, Virtual DOM reconciliation, or SSR support in this branch.

[MIT license](./LICENSE).
