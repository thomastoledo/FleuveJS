import { StreamOperator } from "../../observable/observable";
type Task<T, U> = (value: T, signal: AbortSignal) => PromiseLike<U> | U;
/** Replace the active task with the latest input. */
export declare function switchTask<T, U>(run: Task<T, U>): StreamOperator<T, U>;
/** Let the active task finish, retaining at most the latest waiting input. */
export declare function exhaustLatest<T, U>(run: Task<T, U>): StreamOperator<T, U>;
export type { PipeOperator, StreamOperator } from "../../observable/observable";
