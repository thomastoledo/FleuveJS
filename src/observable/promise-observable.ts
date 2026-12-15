import { isFunction } from "../helpers/function.helper";
import {
  isInstanceOfSubscriber,
  OnNext,
  Subscriber,
  subscriberOf,
  Subscription,
} from "../models";
import {
  OperationResult,
  OperationResultFlag,
  OperatorFunction,
} from "../models/operator";
import { fork } from "../operators";
import { Observable } from "./observable";

export class PromiseObservable<T>
  extends Observable<T>
{
  private promise: Promise<void>;

  constructor(promise: Promise<T>) {
    super();
    this.promise = promise
      .then((res: T) => {
        this.innerSequence.push(new OperationResult(res));
      })
      .catch((err: Error) => {
        this.innerSequence.push(
          new OperationResult(
            void 0 as any,
            OperationResultFlag.OperationError,
            err
          )
        );
      });
  }

  protected pipeValues<U = any>(
    ...operations: OperatorFunction<T, OperationResult<U>>[]
  ): Observable<U> {
    return fork(this, ...operations);
  }

  subscribe(subscriber: Subscriber<T> | OnNext<T> = () => {}): Subscription {
    if (!isFunction(subscriber) && !isInstanceOfSubscriber(subscriber)) {
      throw new Error("Please provide either a function or a Subscriber");
    }

    const observer = isFunction(subscriber) ? subscriberOf(subscriber) : subscriber;
    const { registered, subscription } = this.registerSubscriber(observer);

    void this.promise.then(() => {
      if (subscription.closed) return;
      try {
        this.executeSubscriber(this.innerSequence, registered);
      } finally {
        subscription.unsubscribe();
      }
    });
    return subscription;
  }
}
