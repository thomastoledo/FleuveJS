import { Subscription } from "../../models/subscription";
import { asStreamOperator, ConnectedObservable, StreamOperator } from "../../observable/observable";

type Task<T, U> = (value: T, signal: AbortSignal) => PromiseLike<U> | U;
type QueueMode = "switch" | "exhaustLatest";

/** Replace the active task with the latest input. */
export function switchTask<T, U>(run: Task<T, U>): StreamOperator<T, U> {
  return taskTransform(run, "switch");
}

/** Let the active task finish, retaining at most the latest waiting input. */
export function exhaustLatest<T, U>(run: Task<T, U>): StreamOperator<T, U> {
  return taskTransform(run, "exhaustLatest");
}

function taskTransform<T, U>(run: Task<T, U>, mode: QueueMode) {
  return asStreamOperator<T, U>((source) => new ConnectedObservable<U>((observer) => {
    let upstream: Subscription | undefined;
    let active: AbortController | undefined;
    let pending: { value: T } | undefined;
    let sourceDone = false;
    let delivering = false;

    const subscription = new Subscription(() => {
      const current = active;
      active = undefined;
      pending = undefined;
      try {
        upstream?.unsubscribe();
      } finally {
        current?.abort();
      }
    });

    const finish = () => {
      if (subscription.closed || !sourceDone || active || pending || delivering) return;
      subscription.unsubscribe();
      observer.complete?.();
    };
    const fail = (failure: Error) => {
      if (subscription.closed) return;
      subscription.unsubscribe();
      if (observer.error) observer.error(failure);
      else throw failure;
    };
    const start = (value: T) => {
      const previous = active;
      const current = new AbortController();
      // Install the new identity first: an abort handler can emit reentrantly.
      active = current;
      previous?.abort();
      if (active !== current || subscription.closed) return;

      let result: PromiseLike<U> | U;
      try {
        result = run(value, current.signal);
      } catch (failure) {
        if (active === current) fail(failure as Error);
        return;
      }

      void Promise.resolve(result).then(
        (result) => {
          if (active !== current || subscription.closed) return;
          active = undefined;
          delivering = true;
          try {
            observer.next?.(result);
          } catch (error) {
            subscription.unsubscribe();
            throw error;
          } finally {
            delivering = false;
          }

          if (pending && !subscription.closed) {
            const next = pending;
            pending = undefined;
            start(next.value);
          }
          finish();
        },
        (failure) => {
          if (active !== current || subscription.closed) return;
          active = undefined;
          fail(failure);
        }
      );
    };

    try {
      upstream = source.subscribe({
        next: (value) => {
          if (subscription.closed || sourceDone) return;
          if (mode === "exhaustLatest" && (active || delivering)) {
            pending = { value };
          } else {
            start(value);
          }
        },
        error: fail,
        complete: () => {
          sourceDone = true;
          finish();
        },
      });
      // A synchronous source may complete or fail before returning its handle.
      if (subscription.closed) upstream.unsubscribe();
    } catch (failure) {
      subscription.unsubscribe();
      throw failure;
    }

    return subscription;
  }));
}

export type { PipeOperator, StreamOperator } from "../../observable/observable";
