import { fork, fromFunction, map, mutable, of, until } from "../index";
import { Subscription } from "../models/subscription";
import { PromiseObservable } from "./promise-observable";

describe("observable subscription lifecycle", () => {
  it.each(["callback", "observer"])("unsubscribes only the selected %s registration", (kind) => {
    const stream = mutable<number>();
    const next = jest.fn();
    const complete = jest.fn();
    const observer = kind === "callback" ? next : { next, complete };
    const first = stream.subscribe(observer);
    const second = stream.subscribe(observer);

    first.unsubscribe();
    first.unsubscribe();
    expect(first.closed).toBe(true);
    expect(second.closed).toBe(false);
    stream.next(1, 2).close();
    expect(second.closed).toBe(true);
    expect(next.mock.calls).toEqual([[1], [2]]);
    expect(complete).toHaveBeenCalledTimes(kind === "callback" ? 0 : 1);
  });

  it("returns a closed handle when there is no observer", () => {
    expect(of(1).subscribe().closed).toBe(true);
    expect(() => of().subscribe(null as any)).toThrow("Please provide");
  });

  it("skips a subscriber cancelled by an earlier completion handler", () => {
    const stream = mutable<number>();
    const complete = jest.fn();
    stream.subscribe({ complete: () => second.unsubscribe() });
    const second = stream.subscribe({ complete });
    stream.close();
    expect(second.closed).toBe(true);
    expect(complete).not.toHaveBeenCalled();
  });

  it("skips fork subscribers cancelled during dispatch", () => {
    const source = mutable<number>();
    const child = fork(source);
    const complete = jest.fn();
    child.subscribe({ complete });
    child.subscribe(() => second.unsubscribe());
    const next = jest.fn();
    const second = child.subscribe(next);
    source.next(1);
    expect(next).not.toHaveBeenCalled();
    child.close();
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("does not deliver later values in the same synchronous batch after unsubscribe", () => {
    const stream = mutable<number>();
    const attached = jest.fn();
    const next = jest.fn(() => subscription.unsubscribe());
    const subscription = stream.subscribe(next);
    stream.subscribe(attached);
    stream.next(1, 2, 3);
    expect(next.mock.calls).toEqual([[1]]);
    expect(attached.mock.calls).toEqual([[1], [2], [3]]);
  });

  it("keeps a function-backed source live until the subscriber cancels", () => {
    const source = fromFunction((x: number) => x + 1);
    const next = jest.fn();
    const complete = jest.fn();
    const subscription = source.subscribe({ next, complete });
    source(1);
    source(2);
    expect(subscription.closed).toBe(false);
    subscription.unsubscribe();
    source(3);
    expect(next.mock.calls).toEqual([[2], [3]]);
    expect(complete).not.toHaveBeenCalled();
  });

  it("runs teardown once even when it throws or calls unsubscribe again", () => {
    const error = new Error("teardown failed");
    const teardown = jest.fn(() => {
      subscription.unsubscribe();
      throw error;
    });
    const subscription = new Subscription(teardown);
    expect(() => subscription.unsubscribe()).toThrow(error);
    expect(() => subscription.unsubscribe()).not.toThrow();
    expect(teardown).toHaveBeenCalledTimes(1);
  });

  it("releases all live registrations even if one completion callback throws", () => {
    const stream = mutable<number>();
    const error = new Error("observer failed");
    const complete = jest.fn();
    const first = stream.subscribe({ complete: () => { throw error; } });
    stream.subscribe({ complete: () => { throw new Error("second observer failed"); } });
    const last = stream.subscribe({ complete });
    expect(() => stream.close()).toThrow(error);
    expect(first.closed).toBe(true);
    expect(last.closed).toBe(true);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("closes a live fork and its descendants once without closing the source", () => {
    const stream = mutable<number>();
    const next = jest.fn();
    const complete = jest.fn();
    const parent = fork(stream);
    const child = fork(parent);
    const subscription = child.subscribe({ next, complete });
    const sourceNext = jest.fn();
    stream.subscribe(sourceNext);

    stream.next(1);
    parent.close();
    parent.close();
    stream.next(2).close();
    expect(next.mock.calls).toEqual([[1]]);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(sourceNext.mock.calls).toEqual([[1], [2]]);
    expect(subscription.closed).toBe(true);

    const lateNext = jest.fn();
    const lateComplete = jest.fn();
    child.subscribe({ next: lateNext, complete: lateComplete });
    expect(lateNext).not.toHaveBeenCalled();
    expect(lateComplete).toHaveBeenCalledTimes(1);
  });

  it("does not retain finished forks on a closed source", () => {
    const stream = mutable(1);
    const child = fork(stream);
    const complete = jest.fn();
    child.subscribe({ complete });
    stream.close();
    child.close();
    expect(complete).toHaveBeenCalledTimes(1);
    expect((stream as any)._subscribers).toHaveLength(0);
    expect((child as any)._subscribers).toHaveLength(0);
  });

  it("does not replay the result of a stopped operator past the stop point", () => {
    const child = fork(of(1, 2, 3), until((n) => n === 2));
    const next = jest.fn();
    const complete = jest.fn();
    child.subscribe({ next, complete });
    expect(next.mock.calls).toEqual([[1]]);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("does not emit complete after a finite error", () => {
    const failure = new Error("operator failed");
    const error = jest.fn();
    const complete = jest.fn();
    const stream = of(1).pipe(map(() => { throw failure; }));
    const sub = stream.subscribe({ error, complete });
    expect(error).toHaveBeenCalledWith(failure);
    expect(complete).not.toHaveBeenCalled();
    expect(sub.closed).toBe(true);
  });

  it("rethrows an unhandled synchronous error and releases its observer", () => {
    const failure = new Error("operator failed");
    const stream = of(1).pipe(map(() => { throw failure; }));
    expect(() => stream.subscribe(jest.fn())).toThrow(failure);
    expect((stream as any)._subscribers).toHaveLength(0);
  });

  it("surfaces an unhandled error even when subscribe is called without an observer", () => {
    const failure = new Error("operator failed");
    const stream = of(1).pipe(map(() => { throw failure; }));

    expect(() => stream.subscribe()).toThrow(failure);
  });

  it("keeps a second promise observer active when the first unsubscribes", async () => {
    let resolve!: (value: number) => void;
    const source = new PromiseObservable(new Promise<number>((done) => {
      resolve = done;
    }));
    const first = { next: jest.fn(), complete: jest.fn() };
    const second = { next: jest.fn(), complete: jest.fn() };
    source.subscribe(first).unsubscribe();
    const active = source.subscribe(second);

    resolve(42);
    await new Promise<void>((done) => setTimeout(done, 0));

    expect(first.next).not.toHaveBeenCalled();
    expect(first.complete).not.toHaveBeenCalled();
    expect(second.next.mock.calls).toEqual([[42]]);
    expect(second.complete).toHaveBeenCalledTimes(1);
    expect(active.closed).toBe(true);
  });

  it("preserves error delivery before and after a promise-backed fork settles", async () => {
    const failure = new Error("promise failed");
    const source = new PromiseObservable<number>(Promise.reject(failure));
    const child = fork(source);
    const originalError = jest.fn();
    const complete = jest.fn();
    const ignored = child.subscribe(() => {});
    const subscription = child.subscribe({ error: originalError, complete });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(originalError).toHaveBeenCalledWith(failure);
    expect(complete).not.toHaveBeenCalled();
    expect(subscription.closed).toBe(true);
    expect(ignored.closed).toBe(true);
    const lateError = jest.fn();
    expect(child.subscribe({ error: lateError }).closed).toBe(true);
    expect(lateError).toHaveBeenCalledWith(failure);
  });

  it("does not terminate a fork when a live source reports an error", () => {
    const failure = new Error("transient source error");
    const invoke = fromFunction((x: number) => {
      if (!x) throw failure;
      return x;
    });
    const child = fork(invoke.asObservable());
    const error = jest.fn();
    const next = jest.fn();
    const subscription = child.subscribe({ error, next });
    expect(() => invoke(0)).toThrow(failure);
    expect(error).toHaveBeenCalledWith(failure);
    expect(subscription.closed).toBe(false);
    invoke(2);
    expect(next).toHaveBeenCalledWith(2);
  });

  it("releases a fork observer that throws during synchronous replay", () => {
    const child = fork(of(1));
    expect(() => child.subscribe(() => { throw new Error("replay callback"); }))
      .toThrow("replay callback");
    expect((child as any)._subscribers).toHaveLength(0);
  });

  it("allows an omitted observer on a fork and on a promise source", async () => {
    expect(fork(of(1)).subscribe().closed).toBe(true);
    const subscription = new PromiseObservable(Promise.resolve(1)).subscribe();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(subscription.closed).toBe(true);
  });

  it.each([false, true])("suppresses settled promise callbacks after unsubscribe (reject=%s)", async (reject) => {
    const promise = reject ? Promise.reject(new Error("rejected")) : Promise.resolve(1);
    const stream = new PromiseObservable(promise);
    const next = jest.fn();
    const error = jest.fn();
    const complete = jest.fn();
    const subscription = stream.subscribe({ next, error, complete });
    subscription.unsubscribe();

    // Drain both the source's promise chain and its delivery continuation.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(next).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect((stream as any)._subscribers).toHaveLength(0);
  });
});
