import type { Scheme } from "../ui/src/hooks";
import { type Show, makeDummy } from "../ui/src/hooks-dummy";

export const location = {search:""};
export let hooks: ReturnType<typeof makeDummy>;
export function resetMarket(search: string) {
    hooks?.stop();
    location.search = search;
    const query = new URLSearchParams(search);
    const scheme = query.get("scheme");
    const show = (query.get("show") ?? "") as Show;
    
    hooks = makeDummy({
        show,
        stage2: query.get("stage2") === "on",
        markets: query.get("markets") === "none" ? "none" : undefined,
        scheme: scheme === "dark" || scheme === "light" ? (scheme as Scheme) : "auto",
        delay: show === "expiring" ? 250 : 20,
        tick: query.get("tick") === "off" ? 0 : 3000,
        index: query.get("index") === "behind" ? "behind" : query.get("index") === "failed" ? "failed" : undefined,
    });
    // (For the walk: how often an older page of history was asked for.)
    (globalThis as { exMock?: unknown }).exMock = hooks;
}
