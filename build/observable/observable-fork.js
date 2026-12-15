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
import { Observable } from "./observable";
import { isFunction } from "../helpers/function.helper";
import { OperationResult, OperationResultFlag, } from "../models/operator";
import { isInstanceOfSubscriber, subscriberOf, } from "../models/subscription";
var ObservableFork = /** @class */ (function (_super) {
    __extends(ObservableFork, _super);
    function ObservableFork(sourceObs$) {
        var operators = [];
        for (var _i = 1; _i < arguments.length; _i++) {
            operators[_i - 1] = arguments[_i];
        }
        var _this = _super.call(this) || this;
        _this.sourceObs$ = sourceObs$;
        _this.explicitlyClosed = false;
        _this.operators = operators;
        _this._isComplete = false;
        // Completion may occur synchronously, before subscribe() returns its handle.
        var subscription = sourceObs$.subscribe({
            next: function (value) {
                _this._subscribers.slice().forEach(function (subscriber) {
                    if (_this.closedForReplay || !subscriber.next ||
                        _this._subscribers.indexOf(subscriber) < 0)
                        return;
                    var result = _this._executeOperations(value, _this.operators);
                    if (result.isMustStop()) {
                        _this.close();
                    }
                    else if (!result.isFilterNotMatched()) {
                        subscriber.next(result.value);
                    }
                });
            },
            error: function (error) {
                _this._error = error;
                var terminal = !_this.canContinueAfterError(sourceObs$);
                if (terminal) {
                    _this._isComplete = true;
                    _this.detachSource();
                }
                try {
                    _this._subscribers.slice().forEach(function (subscriber) { var _a; return (_a = subscriber.error) === null || _a === void 0 ? void 0 : _a.call(subscriber, error); });
                }
                finally {
                    if (terminal) {
                        _this._subscribers.slice().forEach(function (subscriber) { return subscriber.cancel(); });
                    }
                }
            },
            complete: function () { return _this.finish(); },
        });
        if (_this._isComplete)
            subscription.unsubscribe();
        else
            _this.sourceSubscription = subscription;
        return _this;
    }
    Object.defineProperty(ObservableFork.prototype, "closedForReplay", {
        get: function () {
            return this.explicitlyClosed || !this.canReplay(this.sourceObs$);
        },
        enumerable: false,
        configurable: true
    });
    Object.defineProperty(ObservableFork.prototype, "innerSequence", {
        get: function () {
            return this.sourceObs$.innerSequence;
        },
        set: function (sequence) {
            this._innerSequence = sequence;
        },
        enumerable: false,
        configurable: true
    });
    ObservableFork.prototype.subscribe = function (subscriber) {
        if (subscriber === void 0) { subscriber = function () { }; }
        if (!isFunction(subscriber) && !isInstanceOfSubscriber(subscriber)) {
            throw new Error("Please provide either a function or a Subscriber");
        }
        var observer = isFunction(subscriber) ? subscriberOf(subscriber) : subscriber;
        var _a = this.registerSubscriber(observer), registered = _a.registered, subscription = _a.subscription;
        try {
            if (this.closedForReplay) {
                registered.complete();
                return subscription;
            }
            var newSequence = [];
            var sourceSequence = this.innerSequence;
            for (var _i = 0, sourceSequence_1 = sourceSequence; _i < sourceSequence_1.length; _i++) {
                var event_1 = sourceSequence_1[_i];
                try {
                    if (event_1.isOperationError())
                        throw event_1.error;
                    var result = this._executeOperations(event_1.value, this.operators);
                    newSequence.push(result);
                    if (result.isMustStop())
                        break;
                }
                catch (error) {
                    newSequence.push(new OperationResult(event_1.value, OperationResultFlag.OperationError, error));
                    break;
                }
            }
            this.executeSubscriber(newSequence, registered);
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
    ObservableFork.prototype.close = function () {
        if (this.explicitlyClosed)
            return;
        this.explicitlyClosed = true;
        this.finish();
    };
    ObservableFork.prototype.finish = function () {
        if (this._isComplete)
            return;
        this._isComplete = true;
        this.detachSource();
        this.completeSubscribers();
    };
    ObservableFork.prototype.detachSource = function () {
        var _a;
        (_a = this.sourceSubscription) === null || _a === void 0 ? void 0 : _a.unsubscribe();
        this.sourceSubscription = undefined;
    };
    return ObservableFork;
}(Observable));
export { ObservableFork };
