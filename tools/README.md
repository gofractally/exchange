# Exchange browser UI

Build the repository in PsiDE. The Home entry is `ui/src/main.tsx`. The application uses the authenticated Exchange plugin and never selects the test market from a URL parameter.

Open **Tests** to run all 226 browser checks or rerun a single case. They cover the prepared query wire format, order entry, simulated markets, settlement history, pool balances, time zones, expiry, live subscriptions, Home redirection and the assertions used by the node walk. These checks run against fixtures and the real browser DOM. Live node integration requires a separate deployment. The native sandbox disallows form navigation, so the tests dispatch cancelable submit events to the same React handlers and verify that the page handles them.

The SDK directory contains `host.mjs`, `typecheck.mjs` and `sdk/pql/`. Set `PSIDE_SDK` to that directory.

```sh
node tools/typecheck.mjs "$PSIDE_SDK"
node tools/prepare-ui.mjs "$PSIDE_SDK" --check
```

Run the second command without `--check` after changing the GraphQL files, pinned client schema or PsiDE runtime. Commit the generated TypeScript and the matching runtime modules. The query preparer uses the SDK's PSIO implementation on `rust/ex-client-api/schema.bin`. The modules under `ui/psio` are copied unchanged from the SDK's MIT-licensed PSIO JavaScript library. The declaration file describes the subset used by this UI. PsiDE builds directly from these checked-in files.

