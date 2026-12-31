// This reactor is compiled by PsiDE for wasm32-wasip1. Give it an empty
// environment, no files and no access to the browser outside its imports.
async function instantiateWorker(module, round) {
    let memory;
    const wasi = {
        environ_sizes_get (count, bytes) {
            const view = new DataView(memory.buffer);
            view.setUint32(count, 0, true);
            view.setUint32(bytes, 0, true);
            return 0;
        },
        environ_get () {
            return 0;
        },
        fd_prestat_get () {
            return 8;
        },
        fd_prestat_dir_name () {
            return 8;
        },
        fd_write () {
            return 8;
        },
        proc_exit (code) {
            throw new Error("Worker exited with status " + code);
        }
    };
    const instance = await WebAssembly.instantiate(module, {
        round,
        wasi_snapshot_preview1: wasi
    });
    memory = instance.exports.memory;
    const initialize = instance.exports._initialize;
    if (typeof initialize === "function") initialize();
    return instance;
}// THE PAGE'S MINER MODULE (this site's /miner.wasm: packages/user/PowerPlay/miner) as a background
// thread uses it.
//
// The module makes a round's program from the round's seed, with the code the mining service makes it
// with on chain. This file compares what was made with what the round says its program is, compiles it,
// and starts the module once more with the program's two functions as its imports. From then on a run
// of tries is one call into WebAssembly: the two hashes of a try and the round's program, with no
// JavaScript between them.
//
// Nothing here decides what a win is worth or whether it is taken: the mining service checks every win
// by calling the round's installed program.
const SEED_BYTES = 32;
/** The round's seed (32), its difficulty (1), and the account's number, least significant byte first (8). */ const TICKET_BYTES = 41;
/** One result of the module: a nonce, least significant byte first (8), and its digest (32). */ const RESULT_BYTES = 40;
/** The wins one run keeps. */ const MAX_WINS = 16;
const NOT_THE_ROUNDS = "The mining program made here is not this round's. Reload PoWer Play.";
const noRound = ()=>{
    throw new Error("No round's program is loaded.");
};
// (Read anew after every call: the module's memory may have grown, and the old view with it gone.)
const bytesAt = (wasm, at, length)=>{
    const memory = wasm.memory.buffer;
    if (!Number.isInteger(at) || at < 0 || at + length > memory.byteLength) throw new Error("The miner named a place outside its memory.");
    return new Uint8Array(memory, at, length);
};
/** The program of the round with this seed, as the module makes it. */ async function programOf(miner, seed) {
    if (seed.length !== SEED_BYTES) throw new Error("A round's seed is 32 bytes.");
    const maker = (await instantiateWorker(miner, {
        run: noRound,
        output_hi: noRound
    })).exports;
    bytesAt(maker, maker.seed(), SEED_BYTES).set(seed);
    const length = maker.make();
    return bytesAt(maker, maker.program(), length).slice();
}
/**
 * The miner for one round. `expected` is the SHA-256 of the round's program as the chain says it: a
 * program that is not that one is not run. (A local spin has no round and gives none.)
 */ async function engineFor(miner, seed, expected) {
    const program = await programOf(miner, seed);
    if (expected) {
        const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", program));
        if (hash.length !== expected.length || hash.some((byte, at)=>byte !== expected[at])) throw new Error(NOT_THE_ROUNDS);
    }
    const compiled = await WebAssembly.compile(program);
    // A round's program is a function: it is given one thing to import and uses it only for a chain's call.
    const imports = WebAssembly.Module.imports(compiled);
    if (imports.length !== 1 || imports[0].module !== "env" || imports[0].name !== "setRetval" || imports[0].kind !== "function") throw new Error("The round's program asks for more than a round's program may.");
    const round = (await WebAssembly.instantiate(compiled, {
        env: {
            setRetval: ()=>{}
        }
    })).exports;
    const wasm = (await instantiateWorker(miner, {
        run: round.run,
        output_hi: round.output_hi
    })).exports;
    return {
        search (ticket, first, tries) {
            if (ticket.length !== TICKET_BYTES) throw new Error("A ticket is 41 bytes.");
            bytesAt(wasm, wasm.ticket(), TICKET_BYTES).set(ticket);
            const tried = wasm.search(BigInt.asUintN(64, first), tries >>> 0);
            const found = wasm.found();
            if (found > MAX_WINS) throw new Error("The miner kept more wins than a run keeps.");
            const results = bytesAt(wasm, wasm.results(), RESULT_BYTES * (1 + found)).slice();
            const view = new DataView(results.buffer);
            const entry = (at)=>({
                    nonce: view.getBigUint64(at * RESULT_BYTES, true),
                    digest: results.subarray(at * RESULT_BYTES + 8, (at + 1) * RESULT_BYTES)
                });
            return {
                tried,
                best: entry(0),
                wins: Array.from({
                    length: found
                }, (_, at)=>entry(at + 1))
            };
        }
    };
}const CHAT = 5597376202496016384n; // accountNumber("chat")
const U64 = 1n << 64n;
const DOMAIN = new TextEncoder().encode("powerplay/app-ticket/v1\0");
const same = (a, b)=>a.length === b.length && a.every((v, i)=>v === b[i]);
// pwp::app_ticket_seed followed by powerplay_core::Ticket::bytes. Leave
// *native* difficulty in the ticket even for much easier room thresholds.
async function ticket(q) {
    const input = new Uint8Array(DOMAIN.length + 32 + 8 + 32 + 32);
    input.set(DOMAIN);
    input.set(q.seed, DOMAIN.length);
    new DataView(input.buffer).setBigUint64(DOMAIN.length + 32, CHAT, true);
    input.set(q.scope, DOMAIN.length + 40);
    input.set(q.challenge, DOMAIN.length + 72);
    const bytes = new Uint8Array(41);
    bytes.set(new Uint8Array(await crypto.subtle.digest("SHA-256", input)));
    bytes[32] = q.difficulty;
    new DataView(bytes.buffer).setBigUint64(33, q.owner, true);
    return bytes;
}
// Compare all 256 bits as a big-endian integer, including for non-power-of-two
// targets. No floats or truncation at a byte boundary.
function meets(digest, effort) {
    const view = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
    let n = 0n;
    for(let i = 0; i < 32; i += 8)n = n << 64n | view.getBigUint64(i);
    return n * BigInt(effort) < 1n << 256n;
}
function createRuntime(load, post) {
    let module;
    const cache = [];
    const active = new Set();
    function engine({ seed, program }) {
        const old = cache.find((r)=>same(seed, r.seed) && same(program, r.program));
        if (old) return old.engine;
        module ??= load().catch((error)=>{
            module = undefined;
            throw error;
        });
        const compiled = module.then((m)=>engineFor(m, seed, program.length ? program : undefined));
        const round = {
            seed,
            program,
            engine: compiled
        };
        cache.unshift(round);
        if (cache.length > 4) cache.pop();
        compiled.catch(()=>{
            const i = cache.indexOf(round);
            if (i !== -1) cache.splice(i, 1);
        });
        return compiled;
    }
    async function run(id, q, nonce) {
        if (q.seed.length !== 32 || q.program.length !== 0 && q.program.length !== 32 || q.scope.length !== 32 || q.challenge.length !== 32 || q.owner <= 0n || q.owner >= U64 || !Number.isInteger(q.difficulty) || q.difficulty < 4 || q.difficulty > 64 || !Number.isInteger(q.effort) || q.effort < 1 || q.effort > 0xffffffff) throw new Error("Invalid room work quote.");
        if (nonce !== undefined && (nonce < 0n || nonce >= U64 - 1n)) return;
        const [miner, bytes] = await Promise.all([
            engine(q),
            ticket(q)
        ]);
        if (nonce !== undefined) {
            // Verification never starts a search, even for invalid proofs.
            if (!active.has(id)) return;
            const { tried, best } = miner.search(bytes, nonce, 1);
            return tried === 1 && best.nonce === nonce && meets(best.digest, q.effort) ? best : undefined;
        }
        // Eight attempts per slice leave time for incoming verification and
        // cancellation. The caller also aborts when its reservation expires.
        const tasks = new MessageChannel();
        try {
            let first = 0;
            while(active.has(id)){
                const { tried, best } = miner.search(bytes, BigInt(first), 8);
                if (!tried) throw new Error("Room miner made no progress.");
                if (meets(best.digest, q.effort)) return best;
                first += tried;
                await new Promise((resolve)=>{
                    tasks.port1.onmessage = ()=>resolve();
                    tasks.port2.postMessage(null);
                });
            }
        } finally{
            tasks.port1.close();
            tasks.port2.close();
        }
    }
    return (command)=>{
        const { id } = command;
        if ("cancel" in command) {
            active.delete(id);
            return;
        }
        active.add(id);
        run(id, command.quote, command.nonce).then((proof)=>{
            if (active.delete(id)) post(proof ? {
                id,
                proof
            } : {
                id
            });
        }, (error)=>{
            if (active.delete(id)) post({
                id,
                error: error instanceof Error ? error.message : String(error)
            });
        });
    };
}const handle = createRuntime(async ()=>{
    const response = await fetch("/room-miner.wasm", {
        cache: "no-cache"
    });
    if (!response.ok) throw new Error("room-miner.wasm: " + response.status);
    return WebAssembly.compile(await response.arrayBuffer());
}, (reply)=>self.postMessage(reply));
self.onmessage = ({ data })=>handle(data);