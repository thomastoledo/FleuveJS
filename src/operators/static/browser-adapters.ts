import { Observable } from "../../observable/observable";
import { mutable } from "./creation/mutable";
import {
  fromFunction,
  ProxyObservableFunction,
} from "./functions/from-function";

export type ObservedMethod<Args extends unknown[], Result> =
  ((...args: Args) => Result) &
  Pick<ProxyObservableFunction<Result>, "subscribe" | "asObservable" | "pipe">;

/** Observe calls made through the returned function without replacing the original method. */
export function observeMethod<Context, Args extends unknown[], Result>(
  receiver: Context,
  method: (this: Context, ...args: Args) => Result
): ObservedMethod<Args, Result> {
  return fromFunction((...args: Args) => method.apply(receiver, args));
}

export interface LocalStorageValue {
  readonly changes: Observable<string | null>;
  read(): string | null;
  refresh(): string | null;
  set(value: string): void;
  remove(): void;
}

export type StorageBackend = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Observe storage changes made through this adapter, or request a snapshot with refresh(). */
export function localStorageValue(
  key: string,
  storage?: StorageBackend
): LocalStorageValue {
  const values = mutable<string | null>();
  const backend = () => storage ?? globalThis.localStorage;
  const read = () => backend().getItem(key);
  return {
    changes: values,
    read,
    refresh() {
      const value = read();
      values.next(value);
      return value;
    },
    set(value) {
      backend().setItem(key, value);
      values.next(value);
    },
    remove() {
      backend().removeItem(key);
      values.next(null);
    },
  };
}

export interface IndexedDBValue<T> {
  readonly changes: Observable<T | undefined>;
  read(signal?: AbortSignal): Promise<T | undefined>;
  refresh(signal?: AbortSignal): Promise<T | undefined>;
  set(value: T, signal?: AbortSignal): Promise<void>;
  remove(signal?: AbortSignal): Promise<void>;
}

/** Adapt one key in an existing out-of-line-key object store. The caller owns the database. */
export function indexedDBValue<T>(
  database: IDBDatabase,
  storeName: string,
  key: IDBValidKey
): IndexedDBValue<T> {
  const values = mutable<T | undefined>();
  const transact = <Result>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<Result>,
    signal?: AbortSignal
  ): Promise<Result> => new Promise((resolve, reject) => {
    const abortReason = () => signal?.reason ??
      new DOMException("IndexedDB operation aborted", "AbortError");
    if (signal?.aborted) {
      reject(abortReason());
      return;
    }

    const transaction = database.transaction(storeName, mode);
    let request: IDBRequest<Result>;
    const abort = () => {
      try {
        transaction.abort();
      } catch {
        // A transaction already committing or finished cannot be rolled back.
        // Its completion or abort event still determines the result.
      }
    };
    const cleanup = () => signal?.removeEventListener("abort", abort);
    transaction.onabort = () => {
      cleanup();
      reject(signal?.aborted ? abortReason()
        : transaction.error ?? new Error("IndexedDB transaction aborted"));
    };
    transaction.oncomplete = () => {
      cleanup();
      if (request.error) reject(request.error);
      else resolve(request.result);
    };
    signal?.addEventListener("abort", abort, { once: true });
    try {
      request = operation(transaction.objectStore(storeName));
    } catch (error) {
      cleanup();
      abort();
      reject(signal?.aborted ? abortReason() : error);
    }
  });

  const read = (signal?: AbortSignal): Promise<T | undefined> =>
    transact("readonly", (store) => store.get(key), signal);

  return {
    changes: values,
    read,
    async refresh(signal) {
      const value = await read(signal);
      values.next(value);
      return value;
    },
    async set(value, signal) {
      const committedValue: T = await transact("readwrite", (store) => {
        store.put(value, key);
        return store.get(key);
      }, signal);
      values.next(committedValue);
    },
    async remove(signal) {
      await transact("readwrite", (store) => store.delete(key), signal);
      values.next(undefined);
    },
  };
}
