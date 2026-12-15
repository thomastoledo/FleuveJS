import { filterNonFunctions, isFunction } from "../helpers/function.helper";
import {
  OperationResult,
  OperationResultFlag,
  OperatorFunction,
} from "../models/operator";
import {
  isInstanceOfSubscriber,
  subscriberOf,
  OnNext,
  Subscriber,
  Subscription,
} from "../models/subscription";


type RegisteredSubscriber<T> = Subscriber<T> & {
  complete: () => void;
  cancel: () => void;
};

export class Observable<T = never> {

  protected _innerSequence!: OperationResult<T>[];
  protected _subscribers: RegisteredSubscriber<T>[] = [];
  protected _isComplete: boolean = true;
  protected _error!: Error;

  protected get closedForReplay(): boolean {
    return false;
  }

  protected canReplay(source: Observable<any>): boolean {
    return !source.closedForReplay;
  }

  protected canContinueAfterError(source: Observable<any>): boolean {
    return !source._isComplete;
  }

  protected get innerSequence() {
    return this._innerSequence;
  }

  protected set innerSequence(sequence: OperationResult<T>[]) {
    this._innerSequence = sequence;
  }

  constructor(...initialSequence: T[]) {
    this.innerSequence = initialSequence.map(
      (value) => new OperationResult(value)
    );
  }

  pipe<U = any>(
    ...operations: OperatorFunction<T, OperationResult<U>>[]
  ): Observable<U> {
    const obs$ = new Observable<U>();

    const newSequence: OperationResult<U>[] = [];
    const sourceSequence = this.innerSequence;
    for (let i = 0, l = sourceSequence.length; i < l && !sourceSequence[i].isMustStop(); i++ ) {
      try {
        const operationResult = this._executeOperations(
          sourceSequence[i].value,
          operations
        );
        if (!operationResult.isFilterNotMatched()) {
          newSequence.push(operationResult);
        }
      } catch (error) {
        newSequence.push(new OperationResult(sourceSequence[i].value as any, OperationResultFlag.OperationError, error as Error));
        i = l;
      }
    }

    
    obs$.innerSequence = newSequence;
    return obs$;
  }

  subscribe(subscriber?: OnNext<T> | Subscriber<T> | undefined): Subscription {
    if (subscriber === undefined) {
      this.executeSubscriber(this.innerSequence);
      const subscription = new Subscription();
      subscription.unsubscribe();
      return subscription;
    }

    if (!isFunction(subscriber) && !isInstanceOfSubscriber(subscriber)) {
      throw new Error("Please provide either a function or a Subscriber");
    }

    const observer = isFunction(subscriber) ? subscriberOf(subscriber) : subscriber;
    const { registered, subscription } = this.registerSubscriber(observer);

    try {
      this.executeSubscriber(this.innerSequence, registered);
    } catch (error) {
      subscription.unsubscribe();
      throw error;
    } finally {
      if (this._isComplete) subscription.unsubscribe();
    }
    return subscription;
  }

  protected registerSubscriber(observer: Subscriber<T>): {
    registered: RegisteredSubscriber<T>;
    subscription: Subscription;
  } {
    const { next, error, complete } = observer;
    const registered: RegisteredSubscriber<T> = {
      cancel: () => subscription.unsubscribe(),
      next: next ? (value) => {
        if (!subscription.closed) next.call(observer, value);
      } : undefined,
      error: error ? (failure) => {
        if (!subscription.closed) error.call(observer, failure);
      } : undefined,
      complete: () => {
        if (subscription.closed) return;
        subscription.unsubscribe();
        complete?.call(observer);
      },
    };
    const subscription = new Subscription(() => {
      this._subscribers = this._subscribers.filter((item) => item !== registered);
    });
    this._subscribers.push(registered);
    return { registered, subscription };
  }

  protected completeSubscribers(): void {
    // Release every registration even if an observer's complete callback throws.
    let firstError: { value: unknown } | undefined;
    this._subscribers.slice().forEach((subscriber) => {
      try {
        subscriber.complete();
      } catch (error) {
        if (!firstError) firstError = { value: error };
      }
    });
    if (firstError) throw firstError.value;
  }

  protected executeSubscriber(
    sequence: OperationResult<T>[],
    _subscriber?: Subscriber<T> | undefined,
  ): void {
    for (let i = 0, l = sequence.length; i < l; i++) {
      let operationResult = sequence[i];
      if (operationResult.isOperationError()) {
        this._error = operationResult.error as Error;
        (_subscriber?.error || (() => {throw operationResult.error}))(operationResult.error as Error);
        return;
      }
      
      if (operationResult.isFilterNotMatched()) {
        continue;
      }

      if (operationResult.isMustStop()) {
        break;
      }
      
      _subscriber?.next && _subscriber.next(operationResult.value);
        
    }

    this._isComplete && _subscriber?.complete && _subscriber.complete();
  }

  private _computeValue<T>(
    initValue: T,
    ...operations: OperatorFunction<T, OperationResult<any>>[]
  ): OperationResult<any> {
    let res: OperationResult<any> = new OperationResult(initValue);
    for (let i = 0; i < operations.length; i++) {
      res = operations[i](res.value);
      switch (res.flag) {
        case OperationResultFlag.FilterNotMatched:
        case OperationResultFlag.MustStop:
          i = operations.length;
          break;
        case OperationResultFlag.UnwrapSwitch:
          res = new OperationResult(res.value.innerSequence[res.value.innerSequence.length - 1]?.value);
          break;
        default:
          break;
      }
    }
    return res;
  }

  protected _executeOperations<T, U = any>(
    value: T,
    operators: OperatorFunction<T, OperationResult<U>>[]
  ): OperationResult<U> {
    const computedValue = this._computeValue(
      value as T,
      ...(filterNonFunctions(...operators) as OperatorFunction<
        T,
        OperationResult<U>
      >[])
    );
    return computedValue;
  }
}
