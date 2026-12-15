import { Observable } from "../../observable/observable";
import { ProxyObservableFunction } from "./functions/from-function";
export type ObservedMethod<Args extends unknown[], Result> = ((...args: Args) => Result) & Pick<ProxyObservableFunction<Result>, "subscribe" | "asObservable" | "pipe">;
/** Observe calls made through the returned function without replacing the original method. */
export declare function observeMethod<Context, Args extends unknown[], Result>(receiver: Context, method: (this: Context, ...args: Args) => Result): ObservedMethod<Args, Result>;
export interface LocalStorageValue {
    readonly changes: Observable<string | null>;
    read(): string | null;
    refresh(): string | null;
    set(value: string): void;
    remove(): void;
}
export type StorageBackend = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** Observe storage changes made through this adapter, or request a snapshot with refresh(). */
export declare function localStorageValue(key: string, storage?: StorageBackend): LocalStorageValue;
export interface IndexedDBValue<T> {
    readonly changes: Observable<T | undefined>;
    read(signal?: AbortSignal): Promise<T | undefined>;
    refresh(signal?: AbortSignal): Promise<T | undefined>;
    set(value: T, signal?: AbortSignal): Promise<void>;
    remove(signal?: AbortSignal): Promise<void>;
}
/** Adapt one key in an existing out-of-line-key object store. The caller owns the database. */
export declare function indexedDBValue<T>(database: IDBDatabase, storeName: string, key: IDBValidKey): IndexedDBValue<T>;
