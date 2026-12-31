These files are from [Chat at 864a542](https://github.com/gofractally/chat/tree/864a542883e9bc265b143a0e36e36eb3e3effeb3/side-channels). See [Chat's license](../../Chat-LICENSE). The Wasm module is compiled from the reviewed chat-core source at that revision. Run side-channels/build.py from Chat with the pinned Psibase and PSIO checkouts to reproduce it.

The test host creates disposable signing identities. It has no access to real Chat accounts, membership or funds. It rejects work-enabled policies pending the core work validator.
