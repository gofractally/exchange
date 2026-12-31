These files are from [Chat at a87a438](https://github.com/gofractally/chat/tree/a87a4385ac7a6b1d33af4b0801fcf4414f202658/side-channels). See [Chat's license](../../Chat-LICENSE). The Wasm module is compiled from the reviewed chat-core source at that revision. Run side-channels/build.py from Chat with the pinned Psibase and PSIO checkouts to reproduce it.

The test host creates disposable signing identities. It has no access to real Chat accounts, membership or funds. It rejects work-enabled policies pending the core work validator.
