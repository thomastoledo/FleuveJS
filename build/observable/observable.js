var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
import { filterNonFunctions, isFunction } from "../helpers/function.helper";
import { OperationResult, OperationResultFlag, } from "../models/operator";
import { isInstanceOfSubscriber, subscriberOf, Subscription, } from "../models/subscription";
var Observable = /** @class */ (function () {
    function Observable() {
        var initialSequence = [];
        for (var _i = 0; _i < arguments.length; _i++) {
            initialSequence[_i] = arguments[_i];
        }
        this._subscribers = [];
        this._isComplete = true;
        this.innerSequence = initialSequence.map(function (value) { return new OperationResult(value); });
    }
    Object.defineProperty(Observable.prototype, "closedForReplay", {
        get: function () {
            return false;
        },
        enumerable: false,
        configurable: true
    });
    Observable.prototype.canReplay = function (source) {
        return !source.closedForReplay;
    };
    Observable.prototype.canContinueAfterError = function (source) {
        return !source._isComplete;
    };
    Object.defineProperty(Observable.prototype, "innerSequence", {
        get: function () {
            return this._innerSequence;
        },
        set: function (sequence) {
            this._innerSequence = sequence;
        },
        enumerable: false,
        configurable: true
    });
    Observable.prototype.pipe = function () {
        var operations = [];
        for (var _i = 0; _i < arguments.length; _i++) {
            operations[_i] = arguments[_i];
        }
        var obs$ = new Observable();
        var newSequence = [];
        var sourceSequence = this.innerSequence;
        for (var i = 0, l = sourceSequence.length; i < l && !sourceSequence[i].isMustStop(); i++) {
            try {
                var operationResult = this._executeOperations(sourceSequence[i].value, operations);
                if (!operationResult.isFilterNotMatched()) {
                    newSequence.push(operationResult);
                }
            }
            catch (error) {
                newSequence.push(new OperationResult(sourceSequence[i].value, OperationResultFlag.OperationError, error));
                i = l;
            }
        }
        obs$.innerSequence = newSequence;
        return obs$;
    };
    Observable.prototype.subscribe = function (subscriber) {
        if (subscriber === undefined) {
            this.executeSubscriber(this.innerSequence);
            var subscription_1 = new Subscription();
            subscription_1.unsubscribe();
            return subscription_1;
        }
        if (!isFunction(subscriber) && !isInstanceOfSubscriber(subscriber)) {
            throw new Error("Please provide either a function or a Subscriber");
        }
        var observer = isFunction(subscriber) ? subscriberOf(subscriber) : subscriber;
        var _a = this.registerSubscriber(observer), registered = _a.registered, subscription = _a.subscription;
        try {
            this.executeSubscriber(this.innerSequence, registered);
        }
        catch (error) {
            subscription.unsubscribe();
            throw error;
        }
        finally {
            if (this._isComplete)
                subscription.unsubscribe();
        }
        return subscription;
    };
    Observable.prototype.registerSubscriber = function (observer) {
        var _this = this;
        var next = observer.next, error = observer.error, complete = observer.complete;
        var registered = {
            cancel: function () { return subscription.unsubscribe(); },
            next: next ? function (value) {
                if (!subscription.closed)
                    next.call(observer, value);
            } : undefined,
            error: error ? function (failure) {
                if (!subscription.closed)
                    error.call(observer, failure);
            } : undefined,
            complete: function () {
                if (subscription.closed)
                    return;
                subscription.unsubscribe();
                complete === null || complete === void 0 ? void 0 : complete.call(observer);
            },
        };
        var subscription = new Subscription(function () {
            _this._subscribers = _this._subscribers.filter(function (item) { return item !== registered; });
        });
        this._subscribers.push(registered);
        return { registered: registered, subscription: subscription };
    };
    Observable.prototype.completeSubscribers = function () {
        // Release every registration even if an observer's complete callback throws.
        var firstError;
        this._subscribers.slice().forEach(function (subscriber) {
            try {
                subscriber.complete();
            }
            catch (error) {
                if (!firstError)
                    firstError = { value: error };
            }
        });
        if (firstError)
            throw firstError.value;
    };
    Observable.prototype.executeSubscriber = function (sequence, _subscriber) {
        var _loop_1 = function (i, l) {
            var operationResult = sequence[i];
            if (operationResult.isOperationError()) {
                this_1._error = operationResult.error;
                ((_subscriber === null || _subscriber === void 0 ? void 0 : _subscriber.error) || (function () { throw operationResult.error; }))(operationResult.error);
                return { value: void 0 };
            }
            if (operationResult.isFilterNotMatched()) {
                return "continue";
            }
            if (operationResult.isMustStop()) {
                return "break";
            }
            (_subscriber === null || _subscriber === void 0 ? void 0 : _subscriber.next) && _subscriber.next(operationResult.value);
        };
        var this_1 = this;
        for (var i = 0, l = sequence.length; i < l; i++) {
            var state_1 = _loop_1(i, l);
            if (typeof state_1 === "object")
                return state_1.value;
            if (state_1 === "break")
                break;
        }
        this._isComplete && (_subscriber === null || _subscriber === void 0 ? void 0 : _subscriber.complete) && _subscriber.complete();
    };
    Observable.prototype._computeValue = function (initValue) {
        var _a;
        var operations = [];
        for (var _i = 1; _i < arguments.length; _i++) {
            operations[_i - 1] = arguments[_i];
        }
        var res = new OperationResult(initValue);
        for (var i = 0; i < operations.length; i++) {
            res = operations[i](res.value);
            switch (res.flag) {
                case OperationResultFlag.FilterNotMatched:
                case OperationResultFlag.MustStop:
                    i = operations.length;
                    break;
                case OperationResultFlag.UnwrapSwitch:
                    res = new OperationResult((_a = res.value.innerSequence[res.value.innerSequence.length - 1]) === null || _a === void 0 ? void 0 : _a.value);
                    break;
                default:
                    break;
            }
        }
        return res;
    };
    Observable.prototype._executeOperations = function (value, operators) {
        var computedValue = this._computeValue.apply(this, __spreadArray([value], filterNonFunctions.apply(void 0, operators), false));
        return computedValue;
    };
    return Observable;
}());
export { Observable };
