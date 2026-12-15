import { indexedDBValue, localStorageValue, observeMethod, StorageBackend } from "./browser-adapters";
import { fork, map } from "../index";

describe("observeMethod", () => {
  it("preserves this, arguments and results without patching the object", () => {
    const model = {
      total: 1,
      add(first: number, second: number) {
        this.total += first + second;
        return this.total;
      },
    };
    const original = model.add;
    const add = observeMethod(model, original);
    const first = jest.fn();
    const second = jest.fn();
    const filtered = jest.fn();
    const subscription = add.subscribe(first);
    add.subscribe(second);
    fork(add.asObservable(), map((n: number) => n * 2)).subscribe(filtered);

    expect(add(2, 3)).toBe(6);
    subscription.unsubscribe();
    expect(add(4, 5)).toBe(15);
    expect(model.add).toBe(original);
    expect(model.add(1, 0)).toBe(16);
    expect(first.mock.calls).toEqual([[6]]);
    expect(second.mock.calls).toEqual([[6], [15]]);
    expect(filtered.mock.calls).toEqual([[12], [30]]);
  });

  it("preserves the original error and Promise return value", () => {
    const failure = new Error("not available");
    const pending = Promise.resolve("ready");
    const receiver = {
      throwOrResolve(shouldThrow: boolean) {
        if (shouldThrow) throw failure;
        return pending;
      },
    };
    const invoke = observeMethod(receiver, receiver.throwOrResolve);
    const error = jest.fn();
    const next = jest.fn();
    invoke.subscribe({ error, next });
    expect(() => invoke(true)).toThrow(failure);
    expect(error).toHaveBeenCalledWith(failure);
    expect(invoke(false)).toBe(pending);
    expect(next).toHaveBeenCalledWith(pending);
  });
});

describe("localStorageValue", () => {
  it("does not read on setup, and shares successful writes across subscribers", () => {
    const storage: StorageBackend = {
      getItem: jest.fn().mockReturnValueOnce("external").mockReturnValueOnce("changed externally"),
      setItem: jest.fn(),
      removeItem: jest.fn(),
    };
    const value = localStorageValue("theme", storage);
    const first = jest.fn();
    const second = jest.fn();
    const subscription = value.changes.subscribe(first);
    value.changes.subscribe(second);
    expect(storage.getItem).not.toHaveBeenCalled();

    expect(value.read()).toBe("external");
    expect(first).not.toHaveBeenCalled();
    value.set("dark");
    expect(storage.setItem).toHaveBeenCalledWith("theme", "dark");
    expect(value.refresh()).toBe("changed externally");
    subscription.unsubscribe();
    value.remove();

    expect(storage.removeItem).toHaveBeenCalledWith("theme");
    expect(first.mock.calls).toEqual([["dark"], ["changed externally"]]);
    expect(second.mock.calls).toEqual([["dark"], ["changed externally"], [null]]);
  });

  it("supports real window.localStorage and reports a missing key as null", () => {
    const value = localStorageValue("fleuvejs-local-storage-test");
    value.set("yes");
    expect(window.localStorage.getItem("fleuvejs-local-storage-test")).toBe("yes");
    expect(value.read()).toBe("yes");
    value.remove();
    expect(value.read()).toBeNull();
  });

  it("does not emit for a rejected write", () => {
    const failure = new Error("storage quota");
    const storage = {
      getItem: jest.fn(),
      setItem: jest.fn(() => { throw failure; }),
      removeItem: jest.fn(),
    };
    const value = localStorageValue("theme", storage);
    const next = jest.fn();
    value.changes.subscribe(next);
    expect(() => value.set("dark")).toThrow(failure);
    expect(next).not.toHaveBeenCalled();
  });
});

describe("indexedDBValue", () => {
  const setup = () => {
    const request = { result: undefined as unknown, error: null as Error | null };
    const store = {
      get: jest.fn(() => request),
      put: jest.fn(() => request),
      delete: jest.fn(() => request),
    };
    const transaction = {
      error: null as Error | null,
      abort: jest.fn(),
      objectStore: jest.fn(() => store),
      oncomplete: () => { throw new Error("No transaction started"); },
      onabort: () => { throw new Error("No transaction started"); },
    };
    const database = { transaction: jest.fn(() => transaction) };
    const value = indexedDBValue<{ count: number }>(
      database as unknown as IDBDatabase, "cache", "counter",
    );
    return { value, database, transaction, request, store };
  };

  it("waits for completion and passes the committed snapshot to live subscribers", async () => {
    const { value, database, request, store, transaction } = setup();
    const first = jest.fn();
    const second = jest.fn();
    const subscription = value.changes.subscribe(first);
    value.changes.subscribe(second);
    expect(database.transaction).not.toHaveBeenCalled();

    const pending = value.set({ count: 2 });
    const committed = { count: 2 };
    request.result = committed;
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    transaction.oncomplete();
    await pending;
    expect(database.transaction).toHaveBeenCalledWith("cache", "readwrite");
    expect(transaction.objectStore).toHaveBeenCalledWith("cache");
    expect(store.put).toHaveBeenCalledWith({ count: 2 }, "counter");
    expect(store.get).toHaveBeenCalledWith("counter");
    expect(first).toHaveBeenCalledWith(committed);
    expect(second).toHaveBeenCalledWith(committed);

    subscription.unsubscribe();
    const removing = value.remove();
    expect(store.delete).toHaveBeenCalledWith("counter");
    request.result = undefined;
    transaction.oncomplete();
    await removing;
    expect(first).toHaveBeenCalledTimes(1);
    expect(second.mock.calls).toEqual([[committed], [undefined]]);
  });

  it("does not emit on read, but emits the value after refresh completes", async () => {
    const { value, database, request, transaction } = setup();
    const next = jest.fn();
    value.changes.subscribe(next);
    const reading = value.read();
    request.result = undefined;
    transaction.oncomplete();
    expect(await reading).toBeUndefined();
    expect(next).not.toHaveBeenCalled();

    const refreshing = value.refresh();
    request.result = { count: 3 };
    expect(next).not.toHaveBeenCalled();
    transaction.oncomplete();
    expect(await refreshing).toEqual({ count: 3 });
    expect(next).toHaveBeenCalledWith({ count: 3 });
    expect(database.transaction).toHaveBeenCalledWith("cache", "readonly");
  });

  it("does not emit on abort; surfaces the native error or an explicit fallback", async () => {
    const { value, transaction } = setup();
    const next = jest.fn();
    value.changes.subscribe(next);
    const nativeError = new Error("transaction failed");
    const removing = value.remove();
    transaction.error = nativeError;
    transaction.onabort();
    await expect(removing).rejects.toBe(nativeError);

    const writing = value.set({ count: 2 });
    transaction.error = null;
    transaction.onabort();
    await expect(writing).rejects.toThrow("IndexedDB transaction aborted");
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects a failed request rather than emitting on transaction completion", async () => {
    const { value, request, transaction } = setup();
    const next = jest.fn();
    value.changes.subscribe(next);
    const pending = value.refresh();
    request.error = new Error("request rejected");
    transaction.oncomplete();
    await expect(pending).rejects.toBe(request.error);
    expect(next).not.toHaveBeenCalled();
  });

  it("does not start any transaction with an already aborted signal", async () => {
    const { value, database } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(value.set({ count: 2 }, controller.signal))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(database.transaction).not.toHaveBeenCalled();
  });

  it("aborts pending writes and releases the abort listener without emitting", async () => {
    const { value, transaction } = setup();
    const next = jest.fn();
    value.changes.subscribe(next);
    const controller = new AbortController();
    const removeListener = jest.spyOn(controller.signal, "removeEventListener");
    const pending = value.set({ count: 2 }, controller.signal);
    controller.abort();
    expect(transaction.abort).toHaveBeenCalledTimes(1);
    transaction.onabort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(removeListener).toHaveBeenCalledWith("abort", expect.any(Function));
    expect(next).not.toHaveBeenCalled();
  });

  it("does not undo a write already committed when abort is requested", async () => {
    const { value, request, transaction } = setup();
    const next = jest.fn();
    value.changes.subscribe(next);
    const controller = new AbortController();
    const removeListener = jest.spyOn(controller.signal, "removeEventListener");
    const pending = value.set({ count: 2 }, controller.signal);
    transaction.abort.mockImplementationOnce(() => {
      throw new DOMException("Already committed", "InvalidStateError");
    });
    controller.abort();
    request.result = { count: 2 };
    transaction.oncomplete();
    await expect(pending).resolves.toBeUndefined();
    expect(removeListener).toHaveBeenCalledWith("abort", expect.any(Function));
    expect(next).toHaveBeenCalledWith({ count: 2 });
  });

  it("cleans up the abort hook after a synchronous storage error", async () => {
    const { value, store, transaction } = setup();
    const controller = new AbortController();
    const failure = new Error("not cloneable");
    store.put.mockImplementationOnce(() => { throw failure; });
    const removing = jest.spyOn(controller.signal, "removeEventListener");
    await expect(value.set({ count: 2 }, controller.signal)).rejects.toBe(failure);
    expect(transaction.abort).toHaveBeenCalledTimes(1);
    expect(removing).toHaveBeenCalledWith("abort", expect.any(Function));
    controller.abort();
    expect(transaction.abort).toHaveBeenCalledTimes(1);
  });

  it("rejects setup errors from an unopened or closed database", async () => {
    const database = {
      transaction: () => { throw new Error("database is closed"); },
    } as unknown as IDBDatabase;
    const value = indexedDBValue(database, "cache", "counter");
    await expect(value.read()).rejects.toThrow("database is closed");
  });
});
