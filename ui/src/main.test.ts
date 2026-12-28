import * as networkEntry from "./main";
import * as dummyEntry from "./main-mock";
import { suite } from "../../tests/spec";
const { afterEach, describe, expect, it } = suite("Home entry");

import main from "./main.tsx?raw";
import app from "./app.tsx?raw";
import view from "./view.ts?raw";
import plugin from "./plugin-live.ts?raw";
import live from "./hooks-live.ts?raw";
import dialogs from "./components/dialogs.tsx?raw";
import mock from "./main-mock.tsx?raw";
import html from "../../site/index.html?raw";
import project from "../../app.toml?raw";
import { seen, setTab } from "../../tests/entry";
/** What runs when the file is loaded: every line that begins a statement at the left margin, imports and comments apart. */
const atLoad = main.split("\n").filter((line) => /^\S/.test(line) && !/^(import |\/\/|\}|\);)/.test(line));

/** The entry `file` loaded in a tab at `address`: at the top of it, or in a frame. */
const load = async (file: "./main" | "./main-mock", address: string, top: boolean) => {
    const at = new URL(address);
    const w: Record<string, unknown> = {
        location: { protocol: at.protocol, host: at.host, pathname: at.pathname, search: at.search, hash: at.hash, replace: (to: string) => void seen.push("replace " + to) },
    };
    w.top = top ? w : {};
    seen.length = 0;
    setTab(w);
    const entry = file === "./main" ? networkEntry : dummyEntry;
    (entry as unknown as { mount(): void }).mount();
    return [...seen];
};
afterEach(() => { seen.length = 0; });
describe("the exchange is used in Home, never at its own address", () => {
    it("NOTHING RUNS AT LOAD but the hand-over's question: the first picture is inside `start`", () => {
        expect(atLoad).toEqual(["const start = () => {", "if (!onlyInHome()) start();"]);
        expect(main).toMatch(/import \{[^}]*\bonlyInHome\b[^}]*\} from "\.\/entry-home";/);
        // Everything that draws or reaches the account, the plugin or the dock is inside `start`, and `start` runs once, only when not the top.
        const code = main.replace(/^\s*\/\/.*$/gm, "");
        const outside = code.slice(0, code.indexOf("const start = ")) + code.slice(code.indexOf("if (!onlyInHome())"));
        expect(outside).not.toMatch(/account\.|clientPlugin\(|dock\.|createRoot\(|switchTo|supervisor/i);
        expect(code.match(/\bstart\(\)/g)).toHaveLength(1);
    });
    it("the page has no sign-in of its own and keeps nothing for a way back from another address: no page is left for, and nothing is kept for this tab", () => {
        const page = [main, app, view, plugin, live, dialogs].join("\n");
        expect(page).not.toMatch(/switchTo|ownsTab|onSignIn|needsUser|proceed\(|sessionStorage|<iframe/);
    });
    it("AT THE TOP OF ITS TAB the tab goes to Home with the exchange open at the same place, and nothing is drawn: not before, not after", async () => {
        expect(await load("./main", "https://ex.net.example:8443/?market=2&tab=book#x", true)).toEqual(["replace https://home.net.example:8443/@ex/?market=2&tab=book#x"]);
        expect(await load("./main", "https://ex.net.example/", true)).toEqual(["replace https://home.net.example/@ex/"]);
    });
    it("in a frame the page is drawn, once, and the tab is taken nowhere", async () => {
        expect(await load("./main", "https://ex.net.example:8443/?market=2", false)).toEqual(["root", "drawn"]);
    });
});

describe("the mock is on no network", () => {
    it("its own entry draws the page where it is, at the top of a tab on a host a network's app could have, and hands the tab nowhere", async () => {
        // (The page's own entry there WOULD leave: that is why the mock has one of its own.)
        expect(await load("./main", "https://mocks.localhost:8892/?show=empty", true)).toEqual(["replace https://home.localhost:8892/@mocks/?show=empty"]);
        expect(await load("./main-mock", "https://mocks.localhost:8892/?show=empty", true)).toEqual(["root", "drawn"]);
        expect(mock.replace(/^\s*\/\/.*$/gm, "")).not.toMatch(/common-lib|onlyInHome|location/);
    });
    it("the release and its HTML select the Home entry only", () => {
        expect(project).toMatch(/^\[pages\]\s+source = "site"\s+entry = "ui\/src\/main.tsx"$/m);
        expect(project).not.toContain("main-mock");
        expect(html).toContain('<script type="module" src="/ui/src/main.tsx"></script>');
        expect(html).not.toContain("main-mock");
    });
});
