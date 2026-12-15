import { OnError, Subscription } from "../../models/subscription";
import { Observable } from "../../observable/observable";
type Source<T> = Pick<Observable<T>, "subscribe">;
export type DomChild = Node | string | number;
export interface DomScope {
    element<K extends keyof HTMLElementTagNameMap>(tag: K, ...children: DomChild[]): HTMLElementTagNameMap[K];
    text<T>(source: Source<T>, format?: (value: T) => string): Text;
    bind<T>(source: Source<T>, update: (value: T) => void, error?: OnError): Subscription;
    on<K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, listener: (event: HTMLElementEventMap[K]) => void): void;
    cleanup(dispose: () => void): void;
}
export interface MountOptions {
    /** Render into the host's open shadow root, creating it when needed. */
    shadow?: boolean;
}
export interface MountedView {
    readonly closed: boolean;
    unmount(): void;
}
/** Render once; only the DOM bindings subscribed by the view update afterward. */
export declare function mount(host: Element, render: (scope: DomScope) => Node | readonly Node[], options?: MountOptions): MountedView;
export {};
