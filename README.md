# FleuveJS

![logo](https://raw.githubusercontent.com/nugetchar/FleuveJS/main/logo.png)

A simple Observable Utility library.

## Why?
Observable is called that way because of the philosophy behind: every Observable is a data stream, potentially infinite.
You can add your own data to the Observable, and everyone on the Observable will be notified.

You can also add some pipeline to the Observable, so what you receive has been processed in a convenient way before.

You can bind an Observable behavior to the user's behavior.

An Observable can be forked into multiple other Observables: each Observable child will dispatch some data everytime their parent dispatch some data. You can also close your stream of data, and everyone will know the Observable is complete.

In short:
- potentially infinite source of data;
- cascading Observables by forking a data stream;
- data pre-processing;
- aims to allow practically anything as a source of data: a function execution, a user's action, a scalar value, a websocket...

Any contribution and / or feedback is welcome!

## Installation
`npm i fleuvejs`

Or, if you'd prefer to work on a vanilla project:

```js
import {of, map, mutable} from 'https://unpkg.com/fleuvejs@latest/bundle/observable.bundle.js';
```

## Observables, MutableObservables and ObservableForks

`Observables` are objects containing an inner sequence. Their sequence is finite, and they are immutable.
`MutableObservables` are objects containing an inner sequence too, except this one can be mutated over time. It is infinite, and can be completed with the `.close()` method.
`ObservableFork` are objects created from either `Observable`, `MutableObservable` or `ObservableFork`:
- they can be closed;
- they can be potentially infinite;
- they **cannot** be mutated;
- they can come with pre-processing operations: when the source emits a new value, the pre-processing operations will be executed on it before being passed to the fork's subscribers.

## How To Use Observables

## Instantiate an Observable
```ts
const temperatures$ = of(10, 20, 13, 24);
```

### Pipe the Observable
You can create a new Observable with the `pipe` method.

```ts
const obs$ = of(18729);
const sum$ = obs$.pipe(
    map((x) => (x + '').split('')), 
    map((numbers) => numbers.reduce((acc, curr) => acc + curr, 0))
);
```

### Subscribe to the Observable

```ts
const obs$ = of(12);
obs$.subscribe({
    next: (value) => console.log(value), 
    error: (err) => console.error(err), 
    complete: () => console.log('observable complete')
});

const empty$ = of();
empty$.subscribe((value) => console.log(value)); // will never execute;

// This one will throw an error
obs$.subscribe(42);

// You can as well create a Subscriber object
obs$.subscribe(subscriberOf((x) => console.log(x)));

```

### Unsubscribe from a stream

`subscribe()` returns a subscription. Call `unsubscribe()` to stop receiving
notifications through that subscription. Calling it more than once is safe and
does not call the observer's `complete` callback.

```ts
const updates$ = mutable<number>();
const subscription = updates$.subscribe((value) => console.log(value));
updates$.next(1); // logs 1
subscription.unsubscribe();
updates$.next(2); // no notification
console.log(subscription.closed); // true
```

Unsubscribing does not close the source or cancel the underlying work of a
promise. Close a fork with `fork$.close()` to detach it from its source and
complete its live subscribers and descendant forks, without closing the source.

## How To Use MutableObservables

`MutableObservable` simply extends `Observable`. All of the previous sections also apply to `MutableObservable`.

### Provide new values with `next` and `compile`
```ts
const obs$ = mutable(0);
obs$.next(12, 13, 14, 15, 16); // obs$ inner sequence will now be [ 12, 13, 14, 15, 16 ]
obs$.compile(map((x) => x + 1), map((x) => x * 2)); // obs$ inner sequence will now be [ 26, 28, 30, 32, 34 ]
```

### Close a MutableObservable with `close`

```ts
const obs$ = mutable(0);
obs$.close();
```

## How to use ObservableForks

### `fork` observables

```ts
const obs$ = mutable(12);
const forked$ = fork(obs$, filter(x => x > 15));
forked$.subscribe(x => console.log(x)); // nothing would happen at first
obs$.next(20); // now, 20 would be printed in the browser's console
```

### Stop a fork
No more values will be allowed and the forks will be flagged as complete.

```ts
const obs$ = mutable(12);
const fork1$ = fork(obs$, map(x => x * 2));
const fork2$ = fork(obs$, filter(x => x > 100));

const subscriber = subscriberOf((x) => console.log('fork1$ value', x), () => console.log('fork1 complete'));
fork1$.subscribe(subscriber); // will display "24"

fork2$.subscribe((x) => console.log('fork2$ value', x)); // will display nothing

obs$.close(); // will trigger fork1$'s complete callback
obs$.next(99); // the forks' subscribers won't be triggered
```

### Operators
#### `of` - static
*This operator is static: it means you cannot use it as a parameter for methods such as `pipe`, `compile` or `fork`.*

This operator allows you to create an Observable from discrete values. It creates a finite Observable. Once created, the Observable is automatically complete.

```ts
const obs$ = of(12, 13, 14);
obs$.subscribe(subscriberOf((x) => console.log(x))); // will display "12", "13", "14"
```

#### `from` - static
*This operator is static: it means your cannot use it as a parameter for methods such as `pipe` or `compile`*

This operator works just like `of`, except it will take an array as a parameter, and flatten it.

#### `mutable` - static
*This operator is static: it means your cannot use it as a parameter for methods such as `pipe` or `compile`*

This operator works just like `of`, except it will return a `MutableObservable` instead of an `Observable`.

#### `mutableFrom` - static
*This operator is static: it means your cannot use it as a parameter for methods such as `pipe` or `compile`*

This operator works just like `from`, except it will return a `MutableObservable` instead of an `Observable`.

#### `preProcess` - static
*This operator is static: it means your cannot use it as a parameter for methods such as `pipe` or `compile`*

This operator allows you to create a MutableObservable bearing pre-processing operations. Those operations will execute every time you provide a new value to the MutableObservable.

It is useful if you want to connect to a source of data, and only retrieve those that match a predicate.

In the following example, we assume we want to retrieve some stats about temperatures, and we would like to only retrieve entries where the temperature is > 30°C;

```ts
const obs$ = preProcess(filter(stat => stat.temp > 30));

// displayStat is an arbitrary function we would have to implement
obs$.subscribe(stat => displayStat(stat));

fetch('someUrl')
    .then(res => res.json())
    .then(stats => obs$.next(...stats));
```

#### `fromFunction` - static
*This operator is static: it means your cannot use it as a parameter for methods such as `pipe` or `compile`*

This operator allows you to create a special kind of Observable: it wraps a given function. Each time the function is called, all the subscribers are notified.
You can also fork this Observable by using the `fork` operator with the `asObservable` method.

```ts
function sum(...args: number[]) {
    return args.reduce((acc, curr) => acc + curr, 0);
}

const sum$ = fromFunction(sum);
const fork$ = fork(sum$.asObservable(), map((x) => x * 2));

fork$.subscribe({next: (res) => console.log(res)}); // this should display "8"
```

#### `map`

```ts
const obs$ = of(12);
obs$.pipe(map(x => x * 2)).subscribe((value) => console.log(value)); // will display "24"
```

#### `switchmap`

```ts
const obs$ = of(12);
obs$.pipe(switchmap((x) => {
    if (x > 0) {
        return of(0);
    }
}));
```

#### `switchTask`

Turn source values into cancellable asynchronous tasks. Each subscription starts
its own work. A newer value aborts the previous task, and unsubscribing aborts
the current one. Tasks that ignore the signal may keep running, but their stale
results and errors are discarded.

```ts
import { map, mutable, switchTask } from "fleuvejs";

const queries = mutable<string>();
const results = queries.pipe(
  map((query) => query.trim()),
  switchTask(async (query: string, signal) => {
    const response = await fetch("/search?q=" + encodeURIComponent(query), { signal });
    if (!response.ok) throw new Error("Search failed: " + response.status);
    return response.json();
  }),
  map((items) => items.length)
);

const subscription = results.subscribe({
  next: (count) => console.log(count),
  error: (error) => console.error(error),
});

queries.next("cat");
queries.next("cats"); // Aborts the "cat" request.
subscription.unsubscribe(); // Aborts the "cats" request if it is still pending.
```

Use `source.pipe(...)` to mix synchronous transforms and asynchronous tasks.
Mixed chains subscribe lazily and listen to new values from a live source.
On TypeScript versions that cannot infer a later task's input, annotate its
callback argument as in the example. For long chains, split the chain into
two `pipe` calls to retain TypeScript inference. The old
`switchTask(run)(source)` form still works, and synchronous-only pipes keep
their existing behavior.

When the source completes, the result completes after the latest task settles.
An upstream error or an error from the current task terminates the subscription.

#### `exhaustLatest`

For operations that should not overlap, such as autosave: let the current task
finish and retain only the latest waiting input. If `A` is running and `B`,
`C` and `D` arrive before it finishes, the operator runs `A` then `D`.
Each subscription has its own queue. Completing the source drains the queue;
unsubscribing drops the pending value and aborts active work that honors the
signal. Already committed writes are not rolled back.

```ts
import { exhaustLatest, mutable } from "fleuvejs";

const drafts = mutable<string>();
const saved = drafts.pipe(exhaustLatest((draft) => {
  localStorage.setItem("draft", draft);
  return draft;
}));

const subscription = saved.subscribe({
  next: (draft) => console.log("Saved", draft),
  error: (error) => console.error("Save failed", error),
});
drafts.next("First draft", "Intermediate draft", "Final draft");
```

#### Functions, methods and browser storage

Use `fromFunction(fn)` for a standalone function, or `observeMethod(receiver,
receiver.method)` if it needs its original `this`. Only calls through the
returned wrapper are observed; the original function or object is not patched.
A Promise-returning method still returns and emits its original Promise.

```ts
import { exhaustLatest, indexedDBValue, localStorageValue, observeMethod } from "fleuvejs";

const editor = {
  prefix: "Draft: ",
  format(text: string) { return this.prefix + text; },
};
const format = observeMethod(editor, editor.format);
const local = localStorageValue("draft");
format.subscribe((draft) => local.set(draft));
local.changes.subscribe((draft) => console.log("Local draft", draft));
format("chapter 1"); // Calls editor.format with the correct this and saves the result.

// db is an already-open IDBDatabase with a "drafts" store using out-of-line keys.
const stored = indexedDBValue<string>(db, "drafts", "current");
const saved = format.pipe(exhaustLatest(async (draft, signal) => {
  await stored.set(draft, signal);
  return draft;
}));
const saving = saved.subscribe({ error: console.error });
format("chapter 2");
```

The storage adapters expose `read`, `refresh`, `set`, `remove` and `changes`.
`read` reads without emitting; `refresh` reads and emits. `changes` listens to
this adapter's successful writes/removals and explicit refreshes, not writes
made elsewhere or in another tab. The IndexedDB adapter emits only once its
transaction commits. Pass the operator's signal to cancel an active transaction;
completed writes cannot be undone. The adapter does not create, migrate, or close the database.

#### `filter`

```ts
const obs$ = of(12, 0, -1, 100);
const filtered$ = obs$.pipe(filter(x => x > 10));
filtered$.subscribe((value) => console.log(value)); // will display "12" and "100"
```
#### `until`

```ts
const obs$ = preProcess(until(x => x >= 10));
obs$.subscribe((value) => console.log(value)); // will display 0, 1, ..., 9

for(let i = 0; i < 100; i++) {
    obs$.next(i);
}
```

#### `asLongAs`
```ts
const obs$ = preProcess(asLongAs(x => x < 10));
obs$.subscribe((value) => console.log(value)); // will display 0, 1, ..., 9

for(let i = 0; i < 11; i++) {
    obs$.next(i);
}
```

#### `ifElse`
The `ifElse` operator is pretty useful when it comes to add branches to an Observable. it can be used either on a `pipe` or `compile` method or on a *creation operator* such as `preProcess`.

In the next example, we want to sort out some data and apply a different process according to each value. Values over 30 will trigger logging treatment, while others will just trigger an API call.

```ts
const temperatures = [-15, 0, 12, 16, 30, 35, 45, -8];
const obs$ = preProcess(
    ifElse((x) => x > 30, 
            [tap((x) => logError(`Unexpected value: ${x}`))], 
            [tap((x) => saveTemp(x))])
    );
obs$.next(...temperatures);
```

#### `tap`
The `tap` operator is useful when it comes to trigger a treatment that won't affect the outcome of the `pipe` / `compile` operation.

```ts
const obs$ = of(12);
const piped$ = obs$.pipe(tap(x => console.log(x), map(x => x * 2))); // expected to print 12
piped$.subscribe((x) => console.log(x)); // expected to print 24
```

#### `nth`
The `nth` operator is used to only retrieve the nth event of an `Observable`. If there are `p` events such as `p < n`, then nothing will ever be emitted. Once the nth event has been emitted, the `Observable` that has been created becomes complete.


```ts
const obs$ = of(11, 12, 13, 14, 15);
const nth$ = obs$.pipe(nth(3));
nth$.subscribe((x) => console.log(x)); // will print 13
```

#### `take`
The `take` operator is used to only retrieve a certain amount of events from an `Observable`.
Once the number specified is reached, the newly created Observable becomes complete.

```ts
const obs$ = of(11, 12, 13, 14, 15);
const nth$ = obs$.pipe(take(3));
nth$.subscribe((x) => console.log(x)); // will print 11, 12 and finally 13
```

#### `once`
The `once` operator is use to retrieve only one event from the event sequence of an `Observable`.
It can accept a predicate function as a parameter, though it is optional.

- without a predicate function, it will only consider the first event to come through, and will then return only `complete` flags;
- with a predicate function, it will filter out any event not matching the predicate, until the first matchin event. Once it is matched, it will then only return `complete` flags.

Used on a `pipe` method, it will return an `Observable` with at most one event.
Used on a `compile` method, it will create a new sequence with at most one event. The `MutableObservable` will not be completed.
Used on a `fork` static operator, it will create a new `ObservableFork` that will accept at most one event.
Used on a `preProcess` static operator, it will create a new `MutableObservable` which sequences will contain at most only one event.

## Next Features

### For pipe / fork / compile
- single: check there is only one event matching a predicate
- times: check there are n events matching a predicate
- atLeastTimes: check there are at least n events matching a predicate
- atMostTimes: check there are at most n events matching a predicate
- catchError: catch any error and treat it. Prevents onError to be called
- debounce: debounces the processing of event values
- throttle: throttles the processing of event values
- reduce: reduces the Observable sequence to a unique value
- min: find the min value (with or without predicate)
- max: find the max value (with or without predicate)
- slice: returns a section of the Observable sequence (just like the slice method of the Array prototype)
- some: returns true if at least one event matches a predicate


### Static

#### Creation
- compose: to compose finite and infinite Observable creators

#### Asynchronous
- websocket

#### Replacement
- replaceNth
- replaceN

### Allow to work with IndexedDB
### Allow to work with RxJs Observables
## Small reactive views with native DOM

`mount` renders once. Bindings update the exact text node or DOM property that
depends on a stream. No virtual DOM, templates, compiler, or global document
access at import time. Pass `{ shadow: true }` to use the host's open Shadow
DOM and keep the view's CSS scoped to it.

```ts
import { mount, mutable } from "fleuvejs";

const count = mutable(0);
let current = 0;
const host = document.querySelector("#counter")!;
const view = mount(host, (ui) => {
  const style = ui.element("style", "button { color: rebeccapurple; }");
  const button = ui.element("button", "Count: ", ui.text(count));
  ui.on(button, "click", () => count.next(++current));
  return [style, button];
}, { shadow: true });

// When removing this view:
// view.unmount();
```

- `ui.text(source, format?)` writes plain text. Strings are never interpreted as HTML.
- `ui.bind(source, update, error?)` can set properties such as `input.value`
  or `button.disabled` without replacing those elements.
- `ui.on(element, type, listener)` and `ui.cleanup(dispose)` tie events and
  other resources to the view's lifetime. `view.unmount()` detaches those
  listeners, unsubscribes its bindings, and removes only its own root nodes.
- Rendering runs once per mount. If your view is removed by outside code,
  call `unmount()` explicitly. A native shadow root itself remains attached
  and can be reused. For now there is no keyed list reconciliation, routing, or SSR.
