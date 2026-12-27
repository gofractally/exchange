# Exchange browser UI

Build the repository in PsiDE. The Home entry is `ui/src/main.tsx`. The application uses the authenticated Exchange plugin and never selects the test market from a URL parameter.

Open **Tests** to run all browser checks or rerun a single case. They cover the prepared query wire format, order entry, simulated markets, settlement history, pool balances, time zones, expiry, live subscriptions, Home redirection and the assertions used by the node walk. These checks run against fixtures and the real browser DOM. Live node integration requires a separate deployment. The native sandbox disallows form navigation, so the tests dispatch cancelable submit events to the same React handlers and verify that the page handles them.

The sandbox uses fixture markets with shorter simulated network delays and preserves the original virtual clock for expiry cases. A small style fixture gives the order book and scroll tests a real viewport. If WebKit blocks focus in its test frame, focus checks track the controls that received focus requests. Confirm keyboard navigation and focus rings in Home separately.

Run the same suite outside the editor with a matching kit.

```sh
clpsi pside test . --sdk "$PSIDE_SDK" --browser chromium
clpsi pside test . --sdk "$PSIDE_SDK" --browser webkit
```

The SDK directory contains `host.mjs`, `typecheck.mjs` and `sdk/pql/`. Set `PSIDE_SDK` to that directory.

```sh
node tools/typecheck.mjs "$PSIDE_SDK"
node tools/prepare-ui.mjs "$PSIDE_SDK" --check
```

Run the second command without `--check` after changing the GraphQL files, pinned client schema or PsiDE runtime. Commit the generated TypeScript and the matching runtime modules. The query preparer uses the SDK's PSIO implementation on `rust/ex-client-api/schema.bin`. The modules under `ui/psio` are copied unchanged from the SDK's MIT-licensed PSIO JavaScript library. The declaration file describes the subset used by this UI. PsiDE builds directly from these checked-in files.

