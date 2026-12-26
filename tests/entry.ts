// Run the real production bootstrap with the SDK's Home routing helper.
import { onlyInHome as handoff } from "@psibase/common-lib";

type Tab = Parameters<typeof handoff>[0];
let tab: Tab;
export const seen: string[] = [];
export function setTab(next: Record<string, unknown>) { tab = next as Tab; }
export function onlyInHome() { return handoff(tab); }
export function createRoot() {
    seen.push("root");
    return { render: () => { seen.push("drawn"); } };
}
