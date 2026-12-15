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


const streamOperator = Symbol("FleuveJS stream operator");

type StreamTransform<T, U> = (source: Pick<Observable<T>, "subscribe">) => Observable<U>;
type StreamStage<T, U> = { readonly [streamOperator]: StreamTransform<T, U> };

export type StreamOperator<T, U> = StreamTransform<T, U> & StreamStage<T, U>;

// Use the tagged shape, not its call signature, for contextual typing. This
// makes value callbacks receive T, never T & Observable<T>.
export type PipeOperator<T, U> = OperatorFunction<T, OperationResult<U>> | StreamStage<T, U>;

export function asStreamOperator<T, U>(operation: StreamTransform<T, U>): StreamOperator<T, U> {
  return Object.assign(operation, { [streamOperator]: operation });
}

function isStreamOperator(operation: PipeOperator<any, any>): operation is StreamStage<any, any> {
  return typeof (operation as StreamStage<any, any>)[streamOperator] === "function";
}

type FromPrevious<T> = [T][T extends any ? 0 : never];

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

  pipe(): Observable<T>;
  pipe<A>(a: PipeOperator<T, A>): Observable<A>;
  pipe<A, B>(a: PipeOperator<T, A>, b: PipeOperator<FromPrevious<A>, B>): Observable<B>;
  pipe<A, B, C>(a: PipeOperator<T, A>, b: PipeOperator<FromPrevious<A>, B>, c: PipeOperator<FromPrevious<B>, C>): Observable<C>;
  pipe<A, B, C, D>(
    a: PipeOperator<T, A>, b: PipeOperator<FromPrevious<A>, B>, c: PipeOperator<FromPrevious<B>, C>, d: PipeOperator<FromPrevious<C>, D>
  ): Observable<D>;
  pipe<A, B, C, D, E>(
    a: PipeOperator<T, A>, b: PipeOperator<FromPrevious<A>, B>, c: PipeOperator<FromPrevious<B>, C>, d: PipeOperator<FromPrevious<C>, D>,
    e: PipeOperator<FromPrevious<D>, E>
  ): Observable<E>;
  pipe<A, B, C, D, E, F>(
    a: PipeOperator<T, A>, b: PipeOperator<FromPrevious<A>, B>, c: PipeOperator<FromPrevious<B>, C>, d: PipeOperator<FromPrevious<C>, D>,
    e: PipeOperator<FromPrevious<D>, E>, f: PipeOperator<FromPrevious<E>, F>
  ): Observable<F>;
  pipe<U = any>(...operations: OperatorFunction<T, OperationResult<U>>[]): Observable<U>;
  pipe(
    a: PipeOperator<T, any>, b: PipeOperator<any, any>, c: PipeOperator<any, any>, d: PipeOperator<any, any>,
    e: PipeOperator<any, any>, f: PipeOperator<any, any>, g: PipeOperator<any, any>,
    ...rest: PipeOperator<any, any>[]
  ): Observable<any>;
  pipe(...operations: PipeOperator<any, any>[]): Observable<any> {
    if (!operations.some(isStreamOperator)) {
      return this.pipeValues(...operations as OperatorFunction<T, OperationResult<any>>[]);
    }

    // Synchronous-only pipelines keep their legacy behavior. A mixed pipeline
    // stays connected to the live source, including its initial value(s).
    let current: Observable<any> = new ConnectedObservable<T>((observer) => this.subscribe(observer));
    let values: OperatorFunction<any, OperationResult<any>>[] = [];

    for (const operation of operations) {
      if (isStreamOperator(operation)) {
        if (values.length) current = current.pipeValues(...values);
        current = operation[streamOperator](current);
        values = [];
      } else {
        values.push(operation);
      }
    }
    return values.length ? current.pipeValues(...values) : current;
  }

  protected pipeValues<U = any>(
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

/** Attach only when observed, including when synchronous operators follow a task. */
export class ConnectedObservable<T> extends Observable<T> {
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

  protected pipeValues<U = any>(...operations: OperatorFunction<T, OperationResult<U>>[]): Observable<U> {
    return new ConnectedObservable<U>((observer) => {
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
