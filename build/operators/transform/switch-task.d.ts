import { Observable } from "../../observable/observable";
type Source<T> = Pick<Observable<T>, "subscribe">;
type Task<T, U> = (value: T, signal: AbortSignal) => PromiseLike<U> | U;
/** Replace the active task with the latest input. */
export declare function switchTask<T, U>(run: Task<T, U>): (source: Source<T>) => Observable<U>;
/** Let the active task finish, retaining at most the latest waiting input. */
export declare function exhaustLatest<T, U>(run: Task<T, U>): (source: Source<T>) => Observable<U>;
export {};
