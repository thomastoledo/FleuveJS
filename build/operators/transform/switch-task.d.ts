import { Observable } from "../../observable/observable";
type Source<T> = Pick<Observable<T>, "subscribe">;
/** A cold transform: every subscriber gets its own upstream connection and task. */
export declare function switchTask<T, U>(run: (value: T, signal: AbortSignal) => PromiseLike<U> | U): (source: Source<T>) => Observable<U>;
export {};
