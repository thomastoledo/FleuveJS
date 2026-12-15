import { exhaustLatest, filter, fromFunction, map, mutable, of, switchTask, until } from "../index";
import { Observable } from "./observable";
import { PromiseObservable } from "./promise-observable";

const tick = () => Promise.resolve();

describe("unified pipe", () => {
  it("uses a single lazy, typed chain before and after a task on a live source", async () => {
    const source = mutable(1);
    const run = jest.fn((value: number, signal: AbortSignal) => {
      expect(signal.aborted).toBe(false);
      return value * 10;
    });
    const output: Observable<string> = source.pipe(
      map((n) => n + 1),
      switchTask(run),
      map((n) => n.toFixed(0))
    );
    expect(run).not.toHaveBeenCalled();
    const next = jest.fn();
    const sub = output.subscribe(next);
    await tick();
    source.next(2);
    await tick();
    expect(next.mock.calls).toEqual([["20"], ["30"]]);
    sub.unsubscribe();
    source.next(3);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("infers a task's input from the preceding source and rejects incompatible stages", async () => {
    const source = of("ab");
    const result: Observable<number> = source.pipe(
      switchTask((value, signal) => signal.aborted ? 0 : value.length),
      map((length) => length * 2)
    );
    const next = jest.fn();
    result.subscribe(next);
    await tick();
    expect(next.mock.calls).toEqual([[4]]);

    // @ts-expect-error A number task cannot consume a string source.
    source.pipe(switchTask((value: number) => value * 2));
  });

  it("works when the source is Promise-backed", async () => {
    const source = new PromiseObservable(Promise.resolve(2));
    const result = source.pipe(map((n) => n + 1), exhaustLatest((n: number) => n * 2));
    const value = await new Promise<number>((resolve, reject) => {
      result.subscribe({ next: resolve, error: reject });
    });
    expect(value).toBe(6);
  });

  it("composes independent task operators and value transforms in order", async () => {
    const source = mutable<number>();
    const result = source.pipe(
      filter((n) => n > 0),
      exhaustLatest((n: number) => n * 2),
      map((n) => n + 1),
      switchTask((n: number) => n.toString()),
      map((n) => "saved " + n)
    );
    const next = jest.fn();
    const complete = jest.fn();
    const sub = result.subscribe({ next, complete });
    source.next(0, 1, 2).close();
    await tick();
    await tick();
    await tick();
    expect(next.mock.calls).toEqual([["saved 3"], ["saved 5"]]);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(sub.closed).toBe(true);
  });

  it("keeps method/function wrappers compatible with mixed pipes", async () => {
    const invoke = fromFunction((x: number) => x + 1);
    const next = jest.fn();
    const sub = invoke.pipe(switchTask((n) => n * 2)).subscribe(next);
    expect(invoke(2)).toBe(3);
    await tick();
    expect(next.mock.calls).toEqual([[6]]);
    sub.unsubscribe();
    invoke(3);
    await tick();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("cancels the live task through the final subscription", async () => {
    const source = mutable<number>();
    const signals: AbortSignal[] = [];
    const result = source.pipe(
      map((n) => n + 1),
      switchTask((value, signal) => {
        signals.push(signal);
        return new Promise<number>(() => { void value; });
      }),
      map((n) => String(n))
    );
    const first = result.subscribe();
    const second = result.subscribe();
    source.next(1);
    first.unsubscribe();
    expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
    second.unsubscribe();
    expect(signals[1].aborted).toBe(true);
    await tick();
  });

  it("stops a mixed pipeline when a synchronous operator requests completion", async () => {
    const source = mutable<number>();
    const run = jest.fn((n: number) => n);
    const complete = jest.fn();
    const sub = source.pipe(until((n) => n === 2), switchTask(run)).subscribe({ complete });
    source.next(1, 2, 3);
    await tick();
    expect(run.mock.calls.map(([n]) => n)).toEqual([1]);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(sub.closed).toBe(true);
  });

  it("keeps the previous callable syntax and synchronous-only snapshots", async () => {
    const source = mutable(1);
    const result = source.pipe(map((n) => n * 2));
    source.next(3);
    const pure = jest.fn();
    result.subscribe(pure);
    expect(pure.mock.calls).toEqual([[2]]);

    const legacy = switchTask((n: number) => n * 2)(of(2));
    const next = jest.fn();
    legacy.subscribe(next);
    await tick();
    expect(next.mock.calls).toEqual([[4]]);
  });
});
