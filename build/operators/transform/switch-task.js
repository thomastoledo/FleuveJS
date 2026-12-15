var __extends = (this && this.__extends) || (function () {
    var extendStatics = function (d, b) {
        extendStatics = Object.setPrototypeOf ||
            ({ __proto__: [] } instanceof Array && function (d, b) { d.__proto__ = b; }) ||
            function (d, b) { for (var p in b) if (Object.prototype.hasOwnProperty.call(b, p)) d[p] = b[p]; };
        return extendStatics(d, b);
    };
    return function (d, b) {
        if (typeof b !== "function" && b !== null)
            throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() { this.constructor = d; }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
    };
})();
import { isFunction } from "../../helpers/function.helper";
import { isInstanceOfSubscriber, subscriberOf, Subscription } from "../../models/subscription";
import { Observable } from "../../observable/observable";
/** Replace the active task with the latest input. */
export function switchTask(run) {
    return taskTransform(run, "switch");
}
/** Let the active task finish, retaining at most the latest waiting input. */
export function exhaustLatest(run) {
    return taskTransform(run, "exhaustLatest");
}
function taskTransform(run, mode) {
    return function (source) { return new TaskObservable(function (observer) {
        var upstream;
        var active;
        var pending;
        var sourceDone = false;
        var delivering = false;
        var subscription = new Subscription(function () {
            var current = active;
            active = undefined;
            pending = undefined;
            try {
                upstream === null || upstream === void 0 ? void 0 : upstream.unsubscribe();
            }
            finally {
                current === null || current === void 0 ? void 0 : current.abort();
            }
        });
        var finish = function () {
            var _a;
            if (subscription.closed || !sourceDone || active || pending || delivering)
                return;
            subscription.unsubscribe();
            (_a = observer.complete) === null || _a === void 0 ? void 0 : _a.call(observer);
        };
        var fail = function (failure) {
            if (subscription.closed)
                return;
            subscription.unsubscribe();
            if (observer.error)
                observer.error(failure);
            else
                throw failure;
        };
        var start = function (value) {
            var previous = active;
            var current = new AbortController();
            // Install the new identity first: an abort handler can emit reentrantly.
            active = current;
            previous === null || previous === void 0 ? void 0 : previous.abort();
            if (active !== current || subscription.closed)
                return;
            var result;
            try {
                result = run(value, current.signal);
            }
            catch (failure) {
                if (active === current)
                    fail(failure);
                return;
            }
            void Promise.resolve(result).then(function (result) {
                var _a;
                if (active !== current || subscription.closed)
                    return;
                active = undefined;
                delivering = true;
                try {
                    (_a = observer.next) === null || _a === void 0 ? void 0 : _a.call(observer, result);
                }
                catch (error) {
                    subscription.unsubscribe();
                    throw error;
                }
                finally {
                    delivering = false;
                }
                if (pending && !subscription.closed) {
                    var next = pending;
                    pending = undefined;
                    start(next.value);
                }
                finish();
            }, function (failure) {
                if (active !== current || subscription.closed)
                    return;
                active = undefined;
                fail(failure);
            });
        };
        try {
            upstream = source.subscribe({
                next: function (value) {
                    if (subscription.closed || sourceDone)
                        return;
                    if (mode === "exhaustLatest" && (active || delivering)) {
                        pending = { value: value };
                    }
                    else {
                        start(value);
                    }
                },
                error: fail,
                complete: function () {
                    sourceDone = true;
                    finish();
                },
            });
            // A synchronous source may complete or fail before returning its handle.
            if (subscription.closed)
                upstream.unsubscribe();
        }
        catch (failure) {
            subscription.unsubscribe();
            throw failure;
        }
        return subscription;
    }); };
}
/** Attach only when observed, including when synchronous operators follow a task. */
var TaskObservable = /** @class */ (function (_super) {
    __extends(TaskObservable, _super);
    function TaskObservable(connect) {
        var _this = _super.call(this) || this;
        _this.connect = connect;
        _this._isComplete = false;
        return _this;
    }
    TaskObservable.prototype.subscribe = function (subscriber) {
        if (subscriber === void 0) { subscriber = function () { }; }
        if (!isFunction(subscriber) && !isInstanceOfSubscriber(subscriber)) {
            throw new Error("Please provide either a function or a Subscriber");
        }
        return this.connect(isFunction(subscriber) ? subscriberOf(subscriber) : subscriber);
    };
    TaskObservable.prototype.pipe = function () {
        var _this = this;
        var operations = [];
        for (var _i = 0; _i < arguments.length; _i++) {
            operations[_i] = arguments[_i];
        }
        return new TaskObservable(function (observer) {
            var upstream;
            var subscription = new Subscription(function () { return upstream === null || upstream === void 0 ? void 0 : upstream.unsubscribe(); });
            var finish = function () {
                var _a;
                if (subscription.closed)
                    return;
                subscription.unsubscribe();
                (_a = observer.complete) === null || _a === void 0 ? void 0 : _a.call(observer);
            };
            var fail = function (failure) {
                if (subscription.closed)
                    return;
                subscription.unsubscribe();
                if (observer.error)
                    observer.error(failure);
                else
                    throw failure;
            };
            try {
                upstream = _this.subscribe({
                    next: function (value) {
                        var _a;
                        if (subscription.closed)
                            return;
                        var result;
                        try {
                            result = _this._executeOperations(value, operations);
                        }
                        catch (failure) {
                            fail(failure);
                            return;
                        }
                        if (result.isMustStop())
                            finish();
                        else if (!result.isFilterNotMatched())
                            (_a = observer.next) === null || _a === void 0 ? void 0 : _a.call(observer, result.value);
                    },
                    error: fail,
                    complete: finish,
                });
                if (subscription.closed)
                    upstream.unsubscribe();
            }
            catch (failure) {
                subscription.unsubscribe();
                throw failure;
            }
            return subscription;
        });
    };
    return TaskObservable;
}(Observable));
