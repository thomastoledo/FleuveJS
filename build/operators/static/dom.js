import { Subscription } from "../../models/subscription";
/** Render once; only the DOM bindings subscribed by the view update afterward. */
export function mount(host, render, options) {
    var _a;
    if (options === void 0) { options = {}; }
    var cleanups = [];
    var owned = [];
    var target = host;
    var document = host.ownerDocument;
    var lifetime = new Subscription(function () {
        var firstError;
        while (cleanups.length) {
            try {
                cleanups.pop()();
            }
            catch (error) {
                if (!firstError)
                    firstError = { value: error };
            }
        }
        for (var _i = 0, owned_1 = owned; _i < owned_1.length; _i++) {
            var node = owned_1[_i];
            if (node.parentNode === target)
                target.removeChild(node);
        }
        owned.length = 0;
        if (firstError)
            throw firstError.value;
    });
    function cleanup(dispose) {
        if (lifetime.closed)
            dispose();
        else
            cleanups.push(dispose);
    }
    function ensureOpen() {
        if (lifetime.closed)
            throw new Error("Cannot add bindings to an unmounted view");
    }
    function bind(source, update, error) {
        ensureOpen();
        var subscription = source.subscribe({
            next: function (value) { if (!lifetime.closed)
                update(value); },
            error: error && (function (failure) { if (!lifetime.closed)
                error(failure); }),
        });
        cleanup(function () { return subscription.unsubscribe(); });
        return subscription;
    }
    var scope = {
        element: function (tag) {
            var children = [];
            for (var _i = 1; _i < arguments.length; _i++) {
                children[_i - 1] = arguments[_i];
            }
            var node = document.createElement(tag);
            for (var _a = 0, children_1 = children; _a < children_1.length; _a++) {
                var child = children_1[_a];
                if (typeof child === "object" && child.isConnected) {
                    throw new Error("Cannot move a connected child into a view");
                }
                node.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));
            }
            return node;
        },
        text: function (source, format) {
            if (format === void 0) { format = function (value) { return value == null ? "" : String(value); }; }
            var node = document.createTextNode("");
            bind(source, function (value) {
                var rendered = format(value);
                if (node.data !== rendered)
                    node.data = rendered;
            });
            return node;
        },
        bind: bind,
        on: function (node, type, listener) {
            ensureOpen();
            node.addEventListener(type, listener);
            cleanup(function () { return node.removeEventListener(type, listener); });
        },
        cleanup: cleanup,
    };
    try {
        var rendered = render(scope);
        var roots = Array.isArray(rendered) ? rendered : [rendered];
        // A fragment disappears on append; remember its individual children instead.
        var nodes = [];
        for (var _i = 0, roots_1 = roots; _i < roots_1.length; _i++) {
            var root = roots_1[_i];
            if (root.nodeType === 11)
                nodes.push.apply(nodes, Array.from(root.childNodes));
            else
                nodes.push(root);
        }
        if (nodes.some(function (node) { return node.isConnected || (node.parentNode && node.parentNode.nodeType !== 11); })) {
            throw new Error("A mounted view must return detached nodes");
        }
        if (options.shadow)
            target = (_a = host.shadowRoot) !== null && _a !== void 0 ? _a : host.attachShadow({ mode: "open" });
        for (var _b = 0, nodes_1 = nodes; _b < nodes_1.length; _b++) {
            var node = nodes_1[_b];
            target.appendChild(node);
            owned.push(node);
        }
    }
    catch (error) {
        try {
            lifetime.unsubscribe();
        }
        catch ( /* Preserve the original mount error. */_c) { /* Preserve the original mount error. */ }
        throw error;
    }
    return {
        get closed() { return lifetime.closed; },
        unmount: function () { lifetime.unsubscribe(); },
    };
}
