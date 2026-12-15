var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g;
    return g = { next: verb(0), "throw": verb(1), "return": verb(2) }, typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
import { mutable } from "./creation/mutable";
import { fromFunction, } from "./functions/from-function";
/** Observe calls made through the returned function without replacing the original method. */
export function observeMethod(receiver, method) {
    return fromFunction(function () {
        var args = [];
        for (var _i = 0; _i < arguments.length; _i++) {
            args[_i] = arguments[_i];
        }
        return method.apply(receiver, args);
    });
}
/** Observe storage changes made through this adapter, or request a snapshot with refresh(). */
export function localStorageValue(key, storage) {
    var values = mutable();
    var backend = function () { return storage !== null && storage !== void 0 ? storage : globalThis.localStorage; };
    var read = function () { return backend().getItem(key); };
    return {
        changes: values,
        read: read,
        refresh: function () {
            var value = read();
            values.next(value);
            return value;
        },
        set: function (value) {
            backend().setItem(key, value);
            values.next(value);
        },
        remove: function () {
            backend().removeItem(key);
            values.next(null);
        },
    };
}
/** Adapt one key in an existing out-of-line-key object store. The caller owns the database. */
export function indexedDBValue(database, storeName, key) {
    var values = mutable();
    var transact = function (mode, operation, signal) { return new Promise(function (resolve, reject) {
        var abortReason = function () {
            var _a;
            return (_a = signal === null || signal === void 0 ? void 0 : signal.reason) !== null && _a !== void 0 ? _a : new DOMException("IndexedDB operation aborted", "AbortError");
        };
        if (signal === null || signal === void 0 ? void 0 : signal.aborted) {
            reject(abortReason());
            return;
        }
        var transaction = database.transaction(storeName, mode);
        var request;
        var abort = function () {
            try {
                transaction.abort();
            }
            catch (_a) {
                // A transaction already committing or finished cannot be rolled back.
                // Its completion or abort event still determines the result.
            }
        };
        var cleanup = function () { return signal === null || signal === void 0 ? void 0 : signal.removeEventListener("abort", abort); };
        transaction.onabort = function () {
            var _a;
            cleanup();
            reject((signal === null || signal === void 0 ? void 0 : signal.aborted) ? abortReason()
                : (_a = transaction.error) !== null && _a !== void 0 ? _a : new Error("IndexedDB transaction aborted"));
        };
        transaction.oncomplete = function () {
            cleanup();
            if (request.error)
                reject(request.error);
            else
                resolve(request.result);
        };
        signal === null || signal === void 0 ? void 0 : signal.addEventListener("abort", abort, { once: true });
        try {
            request = operation(transaction.objectStore(storeName));
        }
        catch (error) {
            cleanup();
            abort();
            reject((signal === null || signal === void 0 ? void 0 : signal.aborted) ? abortReason() : error);
        }
    }); };
    var read = function (signal) {
        return transact("readonly", function (store) { return store.get(key); }, signal);
    };
    return {
        changes: values,
        read: read,
        refresh: function (signal) {
            return __awaiter(this, void 0, void 0, function () {
                var value;
                return __generator(this, function (_a) {
                    switch (_a.label) {
                        case 0: return [4 /*yield*/, read(signal)];
                        case 1:
                            value = _a.sent();
                            values.next(value);
                            return [2 /*return*/, value];
                    }
                });
            });
        },
        set: function (value, signal) {
            return __awaiter(this, void 0, void 0, function () {
                var committedValue;
                return __generator(this, function (_a) {
                    switch (_a.label) {
                        case 0: return [4 /*yield*/, transact("readwrite", function (store) {
                                store.put(value, key);
                                return store.get(key);
                            }, signal)];
                        case 1:
                            committedValue = _a.sent();
                            values.next(committedValue);
                            return [2 /*return*/];
                    }
                });
            });
        },
        remove: function (signal) {
            return __awaiter(this, void 0, void 0, function () {
                return __generator(this, function (_a) {
                    switch (_a.label) {
                        case 0: return [4 /*yield*/, transact("readwrite", function (store) { return store.delete(key); }, signal)];
                        case 1:
                            _a.sent();
                            values.next(undefined);
                            return [2 /*return*/];
                    }
                });
            });
        },
    };
}
