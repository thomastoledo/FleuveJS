import { OperationResult, OperatorFunction } from "../models/operator";
import { OnNext, Subscriber, Subscription } from "../models/subscription";
declare const streamOperator: unique symbol;
type StreamTransform<T, U> = (source: Pick<Observable<T>, "subscribe">) => Observable<U>;
type StreamStage<T, U> = {
    readonly [streamOperator]: StreamTransform<T, U>;
};
export type StreamOperator<T, U> = StreamTransform<T, U> & StreamStage<T, U>;
export type PipeOperator<T, U> = OperatorFunction<T, OperationResult<U>> | StreamStage<T, U>;
export declare function asStreamOperator<T, U>(operation: StreamTransform<T, U>): StreamOperator<T, U>;
type FromPrevious<T> = [T][T extends any ? 0 : never];
type RegisteredSubscriber<T> = Subscriber<T> & {
    complete: () => void;
    cancel: () => void;
};
export declare class Observable<T = never> {
    protected _innerSequence: OperationResult<T>[];
    protected _subscribers: RegisteredSubscriber<T>[];
    protected _isComplete: boolean;
    protected _error: Error;
    protected get closedForReplay(): boolean;
    protected canReplay(source: Observable<any>): boolean;
    protected canContinueAfterError(source: Observable<any>): boolean;
    protected get innerSequence(): OperationResult<T>[];
    protected set innerSequence(sequence: OperationResult<T>[]);
    constructor(...initialSequence: T[]);
    pipe(): Observable<T>;
    pipe<A>(a: PipeOperator<T, A>): Observable<A>;
    pipe<A, B>(a: PipeOperator<T, A>, b: PipeOperator<FromPrevious<A>, B>): Observable<B>;
    pipe<A, B, C>(a: PipeOperator<T, A>, b: PipeOperator<FromPrevious<A>, B>, c: PipeOperator<FromPrevious<B>, C>): Observable<C>;
    pipe<A, B, C, D>(a: PipeOperator<T, A>, b: PipeOperator<FromPrevious<A>, B>, c: PipeOperator<FromPrevious<B>, C>, d: PipeOperator<FromPrevious<C>, D>): Observable<D>;
    pipe<A, B, C, D, E>(a: PipeOperator<T, A>, b: PipeOperator<FromPrevious<A>, B>, c: PipeOperator<FromPrevious<B>, C>, d: PipeOperator<FromPrevious<C>, D>, e: PipeOperator<FromPrevious<D>, E>): Observable<E>;
    pipe<A, B, C, D, E, F>(a: PipeOperator<T, A>, b: PipeOperator<FromPrevious<A>, B>, c: PipeOperator<FromPrevious<B>, C>, d: PipeOperator<FromPrevious<C>, D>, e: PipeOperator<FromPrevious<D>, E>, f: PipeOperator<FromPrevious<E>, F>): Observable<F>;
    pipe<U = any>(...operations: OperatorFunction<T, OperationResult<U>>[]): Observable<U>;
    pipe(a: PipeOperator<T, any>, b: PipeOperator<any, any>, c: PipeOperator<any, any>, d: PipeOperator<any, any>, e: PipeOperator<any, any>, f: PipeOperator<any, any>, g: PipeOperator<any, any>, ...rest: PipeOperator<any, any>[]): Observable<any>;
    protected pipeValues<U = any>(...operations: OperatorFunction<T, OperationResult<U>>[]): Observable<U>;
    subscribe(subscriber?: OnNext<T> | Subscriber<T> | undefined): Subscription;
    protected registerSubscriber(observer: Subscriber<T>): {
        registered: RegisteredSubscriber<T>;
        subscription: Subscription;
    };
    protected completeSubscribers(): void;
    protected executeSubscriber(sequence: OperationResult<T>[], _subscriber?: Subscriber<T> | undefined): void;
    private _computeValue;
    protected _executeOperations<T, U = any>(value: T, operators: OperatorFunction<T, OperationResult<U>>[]): OperationResult<U>;
}
/** Attach only when observed, including when synchronous operators follow a task. */
export declare class ConnectedObservable<T> extends Observable<T> {
    private readonly connect;
    constructor(connect: (observer: Subscriber<T>) => Subscription);
    subscribe(subscriber?: Subscriber<T> | OnNext<T>): Subscription;
    protected pipeValues<U = any>(...operations: OperatorFunction<T, OperationResult<U>>[]): Observable<U>;
}
export {};
