import { Observable } from "./observable";
import { OperatorFunction, OperationResult } from "../models/operator";
import { OnNext, Subscriber, Subscription } from "../models/subscription";
export declare class ObservableFork<T> extends Observable<T> {
    private sourceObs$;
    private sourceSubscription?;
    private explicitlyClosed;
    private operators;
    protected get closedForReplay(): boolean;
    protected get innerSequence(): OperationResult<T>[];
    protected set innerSequence(sequence: OperationResult<T>[]);
    constructor(sourceObs$: Observable<T>, ...operators: OperatorFunction<T, OperationResult<any>>[]);
    subscribe(subscriber?: Subscriber<T> | OnNext<T>): Subscription;
    close(): void;
    private finish;
    private detachSource;
}
