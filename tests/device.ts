// Exercise the original date formatting and parsing code without changing the browser's time zone.
let zone = "Pacific/Kiritimati";
export function useZone(next: string) { zone = next; }
const formats = new Map<string, globalThis.Intl.DateTimeFormat>();
const format = (options: globalThis.Intl.DateTimeFormatOptions) => {
    const key = zone + JSON.stringify(options);
    if (!formats.has(key))
        formats.set(key,new globalThis.Intl.DateTimeFormat("en-US",{...options,timeZone:zone}));
    return formats.get(key)!;
};
export const Intl = {
    DateTimeFormat: class {
        constructor(private options: globalThis.Intl.DateTimeFormatOptions | undefined, private fmt: globalThis.Intl.DateTimeFormatOptions) {}
        format(date: globalThis.Date) { return format(this.fmt).format(date); }
    }
};
function local(t: number) {
    const parts = format({hourCycle:"h23", year:"numeric", month:"numeric",day:"numeric",hour:"numeric",minute:"numeric",second:"numeric"}).formatToParts(t);
    const get = (part: string) => Number(parts.find(x=>x.type===part)!.value);
    return globalThis.Date.UTC(get("year"),get("month")-1,get("day"),get("hour"),get("minute"),get("second"));
}
export class Date extends globalThis.Date {
    constructor(time: number,month?: number,day=1,hour=0,minute=0) {
        if (month === undefined) super(time);
        else {
            const target = globalThis.Date.UTC(time,month,day,hour,minute);
            const approx = target * 2 - local(target);
            super(approx + target - local(approx));
        }
    }
    getFullYear() {return new globalThis.Date(local(this.valueOf())).getUTCFullYear();}
    getMonth() {return new globalThis.Date(local(this.valueOf())).getUTCMonth();}
    getDate() {return new globalThis.Date(local(this.valueOf())).getUTCDate();}
    getHours() {return new globalThis.Date(local(this.valueOf())).getUTCHours();}
    getMinutes() {return new globalThis.Date(local(this.valueOf())).getUTCMinutes();}
}
