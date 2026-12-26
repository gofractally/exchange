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
export function clearTimeout(key?: number) {
    if (key === undefined) return;
    if (key < 0) tasks.delete(key);
    else timers.clearTimeout(key);
}
export const Date = { now: () => virtual ? now : globalThis.Date.now() };
const turn = () => new Promise<void>(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
        channel.port1.close();
        channel.port2.close();
        resolve();
    };
    channel.port2.postMessage(null);
});
async function settle() {
    await turn();
    flushSync(() => {});
    await turn();
    flushSync(() => {});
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
    spyOn<T extends object,K extends keyof T>(object:T, key:K) {
        type Method = Extract<T[K], (...args: never[]) => unknown>;
        type Args = Parameters<Method>;
        const original = object[key] as Method;
        const calls: Args[] = [];
        const answers: Awaited<ReturnType<Method>>[] = [];
        let implementation = original;
        const spy = (...args: Args) => {
            calls.push(args);
            if (answers.length) return Promise.resolve(answers.shift());
            return Reflect.apply(implementation,object,args);
        };
        object[key] = spy as T[K];
        return {
            mock: { calls },
            mockImplementation(fn:Method) { implementation = fn; },
            mockResolvedValueOnce(result:Awaited<ReturnType<Method>>) { answers.push(result); }
        };
    }
};
