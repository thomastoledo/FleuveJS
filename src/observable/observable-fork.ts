import { Observable } from "./observable";
import { isFunction } from "../helpers/function.helper";
import {
  OperatorFunction,
  OperationResult,
  OperationResultFlag,
} from "../models/operator";
import {
  isInstanceOfSubscriber,
  OnNext,
  Subscriber,
  subscriberOf,
  Subscription,
} from "../models/subscription";

export class ObservableFork<T> extends Observable<T> {
  private sourceSubscription?: Subscription;
  private explicitlyClosed = false;
  private operators: OperatorFunction<T, OperationResult<any>>[];

  protected get closedForReplay(): boolean {
    return this.explicitlyClosed || !this.canReplay(this.sourceObs$);
  }

  protected get innerSequence(): OperationResult<T>[] {
    return (this.sourceObs$ as any).innerSequence;
  }

  protected set innerSequence(sequence: OperationResult<T>[]) {
    this._innerSequence = sequence;
  }

  constructor(
    private sourceObs$: Observable<T>,
    ...operators: OperatorFunction<T, OperationResult<any>>[]
  ) {
    super();
    this.operators = operators;
    this._isComplete = false;
    // Completion may occur synchronously, before subscribe() returns its handle.
    const subscription = sourceObs$.subscribe({
      next: (value) => {
        this._subscribers.slice().forEach((subscriber) => {
          if (this.closedForReplay || !subscriber.next ||
              this._subscribers.indexOf(subscriber) < 0) return;
          const result = this._executeOperations<T, T>(value, this.operators);
          if (result.isMustStop()) {
            this.close();
          } else if (!result.isFilterNotMatched()) {
            subscriber.next(result.value);
          }
        });
      },
      error: (error) => {
        this._error = error;
        const terminal = !this.canContinueAfterError(sourceObs$);
        if (terminal) {
          this._isComplete = true;
          this.detachSource();
        }
        try {
          this._subscribers.slice().forEach((subscriber) => subscriber.error?.(error));
        } finally {
          if (terminal) {
            this._subscribers.slice().forEach((subscriber) => subscriber.cancel());
          }
        }
      },
      complete: () => this.finish(),
    });
    if (this._isComplete) subscription.unsubscribe();
    else this.sourceSubscription = subscription;
  }

  subscribe(subscriber: Subscriber<T> | OnNext<T> = () => {}): Subscription {
    if (!isFunction(subscriber) && !isInstanceOfSubscriber(subscriber)) {
      throw new Error("Please provide either a function or a Subscriber");
    }

    const observer = isFunction(subscriber) ? subscriberOf(subscriber) : subscriber;
    const { registered, subscription } = this.registerSubscriber(observer);

    try {
      if (this.closedForReplay) {
        registered.complete();
        return subscription;
      }

      const newSequence: OperationResult<T>[] = [];
      const sourceSequence = this.innerSequence;
      for (const event of sourceSequence) {
        try {
          if (event.isOperationError()) throw event.error;
          const result = this._executeOperations(event.value, this.operators);
          newSequence.push(result);
          if (result.isMustStop()) break;
        } catch (error) {
          newSequence.push(new OperationResult(
            event.value,
            OperationResultFlag.OperationError,
            error as Error
          ));
          break;
        }
      }

      this.executeSubscriber(newSequence, registered);
    } catch (error) {
      subscription.unsubscribe();
      throw error;
    } finally {
      if (this._isComplete) subscription.unsubscribe();
    }

    return subscription;
  }

  close(): void {
    if (this.explicitlyClosed) return;
    this.explicitlyClosed = true;
    this.finish();
  }

  private finish(): void {
    if (this._isComplete) return;
    this._isComplete = true;
    this.detachSource();
    this.completeSubscribers();
  }

  private detachSource(): void {
    this.sourceSubscription?.unsubscribe();
    this.sourceSubscription = undefined;
  }
}
