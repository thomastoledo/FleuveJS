import { isFunction } from "../../helpers/function.helper";
import { OperationResult, OperatorFunction } from "../../models/operator";
import { isInstanceOfSubscriber, OnNext, Subscriber, subscriberOf, Subscription } from "../../models/subscription";
import { Observable } from "../../observable/observable";

type Source<T> = Pick<Observable<T>, "subscribe">;

/** A cold transform: every subscriber gets its own upstream connection and task. */
export function switchTask<T, U>(
  run: (value: T, signal: AbortSignal) => PromiseLike<U> | U
): (source: Source<T>) => Observable<U> {
  return (source) => new TaskObservable<U>((observer) => {
    let upstream: Subscription | undefined;
    let active: AbortController | undefined;
    let sourceDone = false;

    const subscription = new Subscription(() => {
      const current = active;
      active = undefined;
      try {
        upstream?.unsubscribe();
      } finally {
        current?.abort();
      }
    });

    const finish = () => {
      if (subscription.closed || !sourceDone || active) return;
      subscription.unsubscribe();
      observer.complete?.();
    };
    const fail = (failure: Error) => {
      if (subscription.closed) return;
      subscription.unsubscribe();
      if (observer.error) observer.error(failure);
      else throw failure;
    };

    try {
      upstream = source.subscribe({
        next: (value) => {
          if (subscription.closed) return;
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
            if (active === current) {
              fail(failure as Error);
            }
            return;
          }

          void Promise.resolve(result).then(
            (value) => {
              if (active !== current || subscription.closed) return;
              active = undefined;
              try {
                observer.next?.(value);
              } finally {
                finish();
              }
            },
            (failure) => {
              if (active !== current || subscription.closed) return;
              active = undefined;
              fail(failure);
            }
          );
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
  });
}

/** Attach only when observed, including when synchronous operators follow a task. */
class TaskObservable<T> extends Observable<T> {
  constructor(private readonly connect: (observer: Subscriber<T>) => Subscription) {
    super();
    this._isComplete = false;
  }

  subscribe(subscriber: Subscriber<T> | OnNext<T> = () => {}): Subscription {
    if (!isFunction(subscriber) && !isInstanceOfSubscriber(subscriber)) {
      throw new Error("Please provide either a function or a Subscriber");
    }
    return this.connect(isFunction(subscriber) ? subscriberOf(subscriber) : subscriber);
  }

  pipe<U = any>(...operations: OperatorFunction<T, OperationResult<U>>[]): Observable<U> {
    return new TaskObservable<U>((observer) => {
      let upstream: Subscription | undefined;
      const subscription = new Subscription(() => upstream?.unsubscribe());
      const finish = () => {
        if (subscription.closed) return;
        subscription.unsubscribe();
        observer.complete?.();
      };
      const fail = (failure: Error) => {
        if (subscription.closed) return;
        subscription.unsubscribe();
        if (observer.error) observer.error(failure);
        else throw failure;
      };
      try {
        upstream = this.subscribe({
          next: (value) => {
            if (subscription.closed) return;
            let result: OperationResult<U>;
            try {
              result = this._executeOperations<T, U>(value, operations);
            } catch (failure) {
              fail(failure as Error);
              return;
            }
            if (result.isMustStop()) finish();
            else if (!result.isFilterNotMatched()) observer.next?.(result.value);
          },
          error: fail,
          complete: finish,
        });
        if (subscription.closed) upstream.unsubscribe();
      } catch (failure) {
        subscription.unsubscribe();
        throw failure;
      }
      return subscription;
    });
  }
}
