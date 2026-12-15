import { filter, map, mutable, of, switchTask, until } from "../../index";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const flush = () => Promise.resolve();

describe("switchTask", () => {
  it("only starts on subscribe and discards stale results even if they ignore abort", async () => {
    const source = mutable<number>();
    const older = deferred<number>();
    const newer = deferred<number>();
    const signals: AbortSignal[] = [];
    const run = jest.fn((n: number, signal: AbortSignal) => {
      signals.push(signal);
      return n === 1 ? older.promise : newer.promise;
    });
    const output = switchTask(run)(source);
    expect(run).not.toHaveBeenCalled();
    const next = jest.fn();
    const subscription = output.subscribe(next);
    source.next(1, 2);
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    newer.resolve(20);
    older.resolve(10);
    await flush();
    expect(next.mock.calls).toEqual([[20]]);
    subscription.unsubscribe();
    expect(signals[1].aborted).toBe(false); // Already settled.
  });

  it("does not deliver an obsolete abort rejection", async () => {
    const source = mutable<number>();
    const error = jest.fn();
    const next = jest.fn();
    const output = switchTask((n: number, signal) =>
      n === 1 ? new Promise<number>((_, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      }) : Promise.resolve(n)
    )(source);
    const sub = output.subscribe({ next, error });
    source.next(1, 2);
    await flush();
    expect(error).not.toHaveBeenCalled();
    expect(next.mock.calls).toEqual([[2]]);
    sub.unsubscribe();
  });

  it("cancels independently for each subscriber and detaches from the source", async () => {
    const source = mutable<number>();
    const calls: { signal: AbortSignal; task: ReturnType<typeof deferred<number>> }[] = [];
    const output = switchTask((_: number, signal) => {
      const task = deferred<number>();
      calls.push({ signal, task });
      return task.promise;
    })(source);
    const first = jest.fn();
    const second = jest.fn();
    const a = output.subscribe(first);
    const b = output.subscribe(second);
    source.next(1);
    a.unsubscribe();
    expect(calls.map(({ signal }) => signal.aborted)).toEqual([true, false]);
    calls[0].task.resolve(10);
    calls[1].task.resolve(20);
    await flush();
    expect(first).not.toHaveBeenCalled();
    expect(second.mock.calls).toEqual([[20]]);
    source.next(2);
    expect(calls).toHaveLength(3);
    b.unsubscribe();
    expect(calls[2].signal.aborted).toBe(true);
    source.next(3);
    expect(calls).toHaveLength(3);
  });

  it("waits for the last result before completing a finite source", async () => {
    const pending = deferred<number>();
    const order: string[] = [];
    const subscription = switchTask((n: number) => n === 1 ? 10 : pending.promise)(of(1, 2))
      .subscribe({ next: (value) => order.push(String(value)), complete: () => order.push("complete") });
    expect(subscription.closed).toBe(false);
    await flush();
    expect(order).toEqual([]);
    pending.resolve(20);
    await flush();
    expect(order).toEqual(["20", "complete"]);
    expect(subscription.closed).toBe(true);
  });

  it("completes an empty source without starting a task", () => {
    const run = jest.fn();
    const complete = jest.fn();
    expect(switchTask(run)(of()).subscribe({ complete }).closed).toBe(true);
    expect(run).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("terminates on a current task rejection, without completing", async () => {
    const failed = deferred<number>();
    const source = mutable<number>();
    const run = jest.fn(() => failed.promise);
    const error = jest.fn();
    const complete = jest.fn();
    const failure = new Error("failed");
    const subscription = switchTask(run)(source).subscribe({ error, complete });
    source.next(1);
    failed.reject(failure);
    await flush();
    expect(error.mock.calls).toEqual([[failure]]);
    expect(complete).not.toHaveBeenCalled();
    expect(subscription.closed).toBe(true);
    source.next(2);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("routes synchronous task errors and aborts on an upstream error", () => {
    const failure = new Error("failed");
    const error = jest.fn();
    const broken = switchTask(() => { throw failure; })(of(1));
    expect(broken.subscribe({ error }).closed).toBe(true);
    expect(() => broken.subscribe()).toThrow(failure);

    let signal: AbortSignal | undefined;
    const source = mutable<number>();
    const run = switchTask((_: number, current) => {
      signal = current;
      return deferred<number>().promise;
    });
    const subscription = run(source).subscribe({ error });
    source.next(1);
    source.compile(map(() => { throw failure; }));
    expect(signal?.aborted).toBe(true);
    expect(subscription.closed).toBe(true);
    expect(error.mock.calls).toEqual([[failure], [failure]]);
  });

  it("ignores a synchronous failure from a task superseded during its own setup", async () => {
    const source = mutable<number>();
    const error = jest.fn();
    const next = jest.fn();
    const output = switchTask((n: number) => {
      if (n === 1) {
        source.next(2);
        throw new Error("superseded");
      }
      return n;
    })(source);
    const sub = output.subscribe({ next, error });
    source.next(1);
    await flush();
    expect(error).not.toHaveBeenCalled();
    expect(next.mock.calls).toEqual([[2]]);
    sub.unsubscribe();
  });

  it("does not swallow a synchronous task error when a downstream observer omits error", () => {
    const failure = new Error("task setup failed");
    const result = switchTask(() => { throw failure; })(of(1)).pipe();
    expect(() => result.subscribe(() => {})).toThrow(failure);
  });

  it("does not re-start a superseded task when abort listeners emit synchronously", async () => {
    const source = mutable<number>();
    const run = jest.fn((n: number, signal: AbortSignal) => {
      if (n === 1) signal.addEventListener("abort", () => source.next(3));
      return n;
    });
    const next = jest.fn();
    const sub = switchTask(run)(source).subscribe(next);
    source.next(1).next(2);
    await flush();
    expect(run.mock.calls.map(([n]) => n)).toEqual([1, 3]);
    expect(next.mock.calls).toEqual([[3]]);
    sub.unsubscribe();
  });

  it("supports lazy downstream operators and propagates completion", async () => {
    const run = jest.fn((n: number) => n + 1);
    const output = switchTask(run)(of(1)).pipe(map((n: number) => n * 10));
    expect(run).not.toHaveBeenCalled();
    expect(() => output.subscribe(null as any)).toThrow("Please provide");
    const next = jest.fn();
    const complete = jest.fn();
    const sub = output.subscribe({ next, complete });
    await flush();
    expect(next.mock.calls).toEqual([[20]]);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(sub.closed).toBe(true);
  });

  it("propagates a chained unsubscribe all the way to the active task", async () => {
    const source = mutable<number>();
    const pending = deferred<number>();
    let signal: AbortSignal | undefined;
    const run = switchTask((_: number, current) => {
      signal = current;
      return pending.promise;
    });
    const output = run(source).pipe(map((value: number) => value));
    const next = jest.fn();
    const subscription = output.subscribe(next);
    source.next(1);
    subscription.unsubscribe();
    expect(signal?.aborted).toBe(true);
    pending.resolve(1);
    await flush();
    expect(next).not.toHaveBeenCalled();
  });

  it("releases a subscription without callbacks and does not mask setup errors", async () => {
    const subscription = switchTask((n: number) => n)(of(1)).pipe().subscribe();
    await flush();
    expect(subscription.closed).toBe(true);
    const failure = new Error("setup failed");
    const broken = switchTask((n: number) => n)({ subscribe: () => { throw failure; } });
    expect(() => broken.pipe().subscribe()).toThrow(failure);
  });

  it("honors filter, stop, and errors in downstream operators", async () => {
    const source = mutable<number>();
    const output = switchTask((n: number) => n)(source);
    const next = jest.fn();
    const complete = jest.fn();
    const stopped = output.pipe(filter((n) => n !== 1), until((n) => n === 2))
      .subscribe({ next, complete });
    const failure = new Error("projection failed");
    const error = jest.fn();
    const failed = output.pipe(map(() => { throw failure; })).subscribe({ error });
    source.next(1);
    await flush();
    expect(error.mock.calls).toEqual([[failure]]);
    expect(failed.closed).toBe(true);
    source.next(2);
    await flush();
    expect(next).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(stopped.closed).toBe(true);
  });
});
