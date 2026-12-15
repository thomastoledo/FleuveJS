import { Subscription } from "../../models/subscription";
import { asStreamOperator, ConnectedObservable } from "../../observable/observable";
/** Replace the active task with the latest input. */
export function switchTask(run) {
    return taskTransform(run, "switch");
}
/** Let the active task finish, retaining at most the latest waiting input. */
export function exhaustLatest(run) {
    return taskTransform(run, "exhaustLatest");
}
function taskTransform(run, mode) {
    return asStreamOperator(function (source) { return new ConnectedObservable(function (observer) {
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
    }); });
}
