import { isFunction } from "../helpers/function.helper";
var Subscription = /** @class */ (function () {
    function Subscription(_unsubscribeCallback) {
        this._unsubscribeCallback = _unsubscribeCallback;
        this._closed = false;
    }
    Object.defineProperty(Subscription.prototype, "closed", {
        get: function () {
            return this._closed;
        },
        enumerable: false,
        configurable: true
    });
    Subscription.prototype.unsubscribe = function () {
        if (this._closed)
            return;
        this._closed = true;
        var callback = this._unsubscribeCallback;
        this._unsubscribeCallback = undefined;
        callback === null || callback === void 0 ? void 0 : callback();
    };
    return Subscription;
}());
export { Subscription };
export var EMPTY_SUBSCRIPTION = new Subscription();
export function isInstanceOfSubscriber(obj) {
    function hasAtLeastOneOfTheseFieldsAsAFunction(obj) {
        var fields = [];
        for (var _i = 1; _i < arguments.length; _i++) {
            fields[_i - 1] = arguments[_i];
        }
        return fields.some(function (field) {
            return obj[field] !== undefined &&
                obj[field] !== null &&
                isFunction(obj[field]);
        });
    }
    return (obj != null && !isFunction(obj) &&
        hasAtLeastOneOfTheseFieldsAsAFunction(obj, "next", "error", "complete"));
}
export function subscriberOf(next, error, complete) {
    var subscriber = { next: next, error: error, complete: complete };
    if (!isInstanceOfSubscriber(subscriber)) {
        throw new Error("Please provide functions for next, error and complete");
    }
    return subscriber;
}
