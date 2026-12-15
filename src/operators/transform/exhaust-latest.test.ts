import { exhaustLatest, mutable, of } from "../../index";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe("exhaustLatest", () => {
  it("runs the first and last of a burst without cancelling the active task", async () => {
    const source = mutable<string>();
    const first = deferred<string>();
    const last = deferred<string>();
    const run = jest.fn((value: string, _: AbortSignal) => value === "A" ? first.promise : last.promise);
    const next = jest.fn();
    const sub = exhaustLatest(run)(source).subscribe(next);

    source.next("A", "B", "C", "D");
    expect(run.mock.calls.map(([value]) => value)).toEqual(["A"]);
    expect(run.mock.calls[0][1].aborted).toBe(false);

    first.resolve("saved A");
    await Promise.resolve();
    expect(run.mock.calls.map(([value]) => value)).toEqual(["A", "D"]);
    last.resolve("saved D");
    await Promise.resolve();
    expect(next.mock.calls).toEqual([["saved A"], ["saved D"]]);
    sub.unsubscribe();
  });

  it("drains the pending value before completing, even when it is undefined", async () => {
    const first = deferred<number>();
    const second = deferred<number>();
    const run = jest.fn((value: number | undefined, _: AbortSignal) => value === undefined ? second.promise : first.promise);
    const events: Array<number | string> = [];
    const sub = exhaustLatest(run)(of(1, 2, undefined))
      .subscribe({ next: (value) => events.push(value), complete: () => events.push("done") });

    expect(run.mock.calls).toEqual([[1, expect.any(AbortSignal)]]);
    first.resolve(1);
    await Promise.resolve();
    expect(run.mock.calls[1][0]).toBeUndefined();
    expect(sub.closed).toBe(false);
    second.resolve(3);
    await Promise.resolve();
    expect(events).toEqual([1, 3, "done"]);
    expect(sub.closed).toBe(true);
  });

  it("unsubscribes upstream, aborts the active task and never starts the pending one", async () => {
    const pending = deferred<number>();
    const source = mutable<number>();
    const run = jest.fn((_: number, __: AbortSignal) => pending.promise);
    const next = jest.fn();
    const sub = exhaustLatest(run)(source).subscribe(next);

    source.next(1, 2);
    sub.unsubscribe();
    expect(run.mock.calls[0][1].aborted).toBe(true);
    source.next(3);
    pending.resolve(1);
    await Promise.resolve();
    expect(run).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
  });

  it("drops pending work on rejection and notifies the error once", async () => {
    const first = deferred<number>();
    const run = jest.fn(() => first.promise);
    const error = jest.fn();
    const complete = jest.fn();
    const sub = exhaustLatest(run)(of(1, 2)).subscribe({ error, complete });
    const failure = new Error("save failed");
    first.reject(failure);
    await Promise.resolve();
    expect(error.mock.calls).toEqual([[failure]]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(complete).not.toHaveBeenCalled();
    expect(sub.closed).toBe(true);
  });

  it("keeps the newest pending input when a result handler emits synchronously", async () => {
    const source = mutable<number>();
    const first = deferred<number>();
    const run = jest.fn((value: number) => value === 1 ? first.promise : value);
    const next = jest.fn((value: number) => {
      if (value === 1) source.next(3, 4);
    });
    const sub = exhaustLatest(run)(source).subscribe(next);
    source.next(1, 2);
    first.resolve(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(run.mock.calls.map(([value]) => value)).toEqual([1, 4]);
    expect(next.mock.calls).toEqual([[1], [4]]);
    sub.unsubscribe();
  });

  it("keeps each observer's task and queue independent", async () => {
    const source = mutable<number>();
    const first = deferred<number>();
    const second = deferred<number>();
    let firstRuns = 0;
    const run = jest.fn((value: number, _: AbortSignal) => {
      if (value === 1) return firstRuns++ === 0 ? first.promise : second.promise;
      return value;
    });
    const aNext = jest.fn();
    const bNext = jest.fn();
    const result = exhaustLatest(run)(source);
    const a = result.subscribe(aNext);
    const b = result.subscribe(bNext);
    source.next(1, 2);
    a.unsubscribe();
    expect(run.mock.calls.map(([, signal]) => signal.aborted)).toEqual([true, false]);
    first.resolve(1);
    second.resolve(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(aNext).not.toHaveBeenCalled();
    expect(bNext.mock.calls).toEqual([[1], [2]]);
    b.unsubscribe();
  });
});
