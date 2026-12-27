// A local clock for expiry checks. Only the model and mounted exchange pages import these functions.
import { flushSync } from "react-dom";

const tasks = new Map<number,{ due: number; run: () => void }>();
let virtual = false, now = 0, id = 0;
const timers = globalThis;
export function setTimeout(fn: () => void, delay = 0): number {
    if (!virtual) return timers.setTimeout(fn, delay);
    const key = --id;
    tasks.set(key, { due: now + Math.max(delay,0), run: fn });
    return key;
}
// Simulate a responsive server in browser fixtures. Keep the exact model
// delays under virtual time and preserve late replies and ordering.
export function replyTimeout(fn: () => void, delay = 0): number {
    if (virtual || delay < 250 || delay > 1000) return setTimeout(fn, delay);
    return setTimeout(fn, delay / 4);
}
export function clearTimeout(key?: number) {
    if (key === undefined) return;
    if (key < 0) tasks.delete(key);
    else timers.clearTimeout(key);
}
const repeating = new Set<number>();
export function setInterval(fn: () => void, delay: number) {
    if (!virtual) return timers.setInterval(fn, delay);
    const key = --id;
    repeating.add(key);
    const run = () => {
        fn();
        if (repeating.has(key)) tasks.set(key, { due: now + Math.max(delay, 1), run });
    };
    tasks.set(key, { due: now + Math.max(delay, 1), run });
    return key;
}
export function clearInterval(key?: number) {
    if (key === undefined) return;
    if (key >= 0) timers.clearInterval(key);
    else { tasks.delete(key); repeating.delete(key); }
}
export const Date = { now: () => virtual ? now : globalThis.Date.now() };
const channel = new MessageChannel();
const turns: Array<() => void> = [];
channel.port1.onmessage = () => turns.shift()?.();
const turn = () => new Promise<void>(resolve => {
    turns.push(resolve);
    channel.port2.postMessage(null);
});
async function settle() {
    // A form can subscribe, receive a stamped quote and then ask for
    // a second quote. Give each render and its effect a full turn.
    for (let i = 0; i < 6; ++i) {
        await turn();
        flushSync(() => {});
    }
}
export async function act(work: () => unknown) {
    let result: unknown;
    flushSync(() => { result = work(); });
    await result;
    await settle();
}

function due(end: number) {
    const next = [...tasks].sort((a,b)=>a[1].due-b[1].due)[0];
    if (!next || next[1].due > end) {
        now = end;
        return false;
    }
    tasks.delete(next[0]);
    now = next[1].due;
    flushSync(() => next[1].run());
    return true;
}
export const vi = {
    useFakeTimers(_options?: {toFake: string[]}) {
        now = globalThis.Date.now();
        virtual = true;
    },
    useRealTimers() {
        tasks.clear();
        repeating.clear();
        virtual = false;
    },
    advanceTimersByTime(ms: number) {
        const end = now + ms;
        while (due(end)) { /* drain */ }
    },
    async advanceTimersByTimeAsync(ms: number) {
        const end = now + ms;
        await settle();
        while (due(end)) await settle();
    },
    async waitFor(check: () => void) {
        const until = timers.Date.now() + 4000;
        for (;;) {
            try { return check(); }
            catch (error) { if (timers.Date.now() >= until) throw error; }
            await new Promise(done => timers.setTimeout(done, 10));
        }
    },
    spyOn<T extends object,K extends keyof T>(object:T, key:K) {
        type Method = Extract<T[K], (...args: never[]) => unknown>;
        type Args = Parameters<Method>;
        const original = object[key] as Method;
        const calls: Args[] = [];
        const answers: Awaited<ReturnType<Method>>[] = [];
        let implementation = original;
        const once: Method[] = [];
        const spy = function(this: unknown, ...args: Args) {
            calls.push(args);
            if (answers.length) return Promise.resolve(answers.shift());
            return Reflect.apply(once.shift() ?? implementation,this,args);
        };
        object[key] = spy as T[K];
        return {
            mock: { calls },
            mockImplementation(fn:Method) { implementation = fn; return this; },
            mockImplementationOnce(fn:Method) { once.push(fn); return this; },
            mockRestore() { object[key] = original as T[K]; },
            mockResolvedValueOnce(result:Awaited<ReturnType<Method>>) { answers.push(result); }
        };
    }
};
