import { openMarket } from "../ui/src/mock-market";
import { useZone } from "./device";

export const location = { search: "", pathname: "/", hash: "" };
export const history = {
    length: 1,
    pushState(_state: unknown, _title: string, url: string) {
        this.length++;
        this.replaceState(_state, _title, url);
    },
    replaceState(_state: unknown, _title: string, url: string) {
        const current = new URL(url, "https://ex.test");
        location.search = current.search;
        location.hash = current.hash;
    },
};

let viewport = { width: 1024, height: 768 };
const changes = new EventTarget();
export const device = { setViewport(size: typeof viewport) {
    viewport = size;
    document.documentElement.toggleAttribute("data-phone", size.width <= 700);
    changes.dispatchEvent(new Event("change"));
}};
export function matchMedia(query: string) {
    return {
        get matches() {
            return [...query.matchAll(/max-(width|height):\s*(\d+)px/g)].every(([, axis, n]) =>
                viewport[axis as keyof typeof viewport] <= Number(n));
        },
        addEventListener: changes.addEventListener.bind(changes),
        removeEventListener: changes.removeEventListener.bind(changes),
    };
}

export let hooks: ReturnType<typeof openMarket>;
export function resetMarket(search: string) {
    useZone("Pacific/Kiritimati");
    hooks?.stop();
    location.search = search;
    hooks = openMarket(search);
}

// The disposable test frame disallows native form submission. Follow a
// successful button click through the form's real, cancelable submit event.
document.addEventListener("click", event => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    if (!button || button.disabled || button.type !== "submit" || !button.form || event.defaultPrevented) return;
    event.preventDefault();
    if (!button.form.noValidate && !button.form.checkValidity()) throw Error("Invalid form");
    const submit = new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: button });
    if (button.form.dispatchEvent(submit)) throw Error("Form submission went unhandled");
});

// The sandbox iframe keeps a fixed desktop width. Mirror the phone fold
// sizing from ex.css when the fixture switches viewport, allow seven
// 22px book rows and give the scroll tests real, bounded viewports.
const fixture = document.createElement("style");
fixture.textContent = [
    "#asks { height:154px; }",
    "[data-phone] #form>.types { display:flex; width:390px; gap:4px; }",
    "[data-phone] #form>.types>button.fold { display:block; width:auto; margin:0 0 0 auto; padding:0 26px 0 14px; font-size:14px; }",
    "#acct { height:64px; overflow:auto; }",
    "#acct::after { content:''; height:240px; display:block; }",
    "#atabs { width:390px; display:flex; overflow-x:auto; }",
    "#atabs > * { flex:0 0 120px; min-width:0; box-sizing:border-box; }",
].join("\n");
document.head.append(fixture);

// Some WebKit sandboxes block focus() in an inactive, opaque-origin
// iframe. In that case only, test which connected input or button the
// page asks to focus. Native focus rings still need a Home integration run.
const probe = document.body.appendChild(document.createElement("button"));
probe.focus();
if (document.activeElement !== probe) {
    let requested: HTMLElement | null = null;
    const focus = HTMLElement.prototype.focus;
    const active = Object.getOwnPropertyDescriptor(Document.prototype, "activeElement")?.get;
    HTMLElement.prototype.focus = function (options?: FocusOptions) {
        focus.call(this, options);
        if (this.isConnected && !this.matches(":disabled")) requested = this;
    };
    const blur = HTMLElement.prototype.blur;
    HTMLElement.prototype.blur = function () {
        blur.call(this);
        if (requested === this) requested = null;
    };
    Object.defineProperty(document, "activeElement", {
        configurable: true,
        get: () => requested?.isConnected ? requested : active?.call(document),
    });
}
probe.remove();
