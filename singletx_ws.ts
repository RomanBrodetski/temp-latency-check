import {
    createPublicClient,
    createWalletClient,
    defineChain,
    webSocket,
    parseEther,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import dotenv from "dotenv";

dotenv.config();

export const abstractZksyncOsTestnet = defineChain({
    id: 42111,
    name: "Abstract ZKsync OS Testnet",
    nativeCurrency: {
        decimals: 18,
        name: "Test Token",
        symbol: "TEST",
    },
    rpcUrls: {
        default: {
            webSocket: ["wss://zksync-os-testnet-abstract.zksync.dev"],
        },
        public: {
            webSocket: ["wss://zksync-os-testnet-abstract.zksync.dev"],
        },
    },
    blockTime: 250,
    testnet: true,
});

const wallet = privateKeyToAccount(process.env.PK! as `0x${string}`);

function calculateStats(times: number[]) {
    const min = Math.min(...times);
    const max = Math.max(...times);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    return { min, max, avg: Math.round(avg * 100) / 100 };
}

async function main() {
    console.log("Starting single transaction test (WebSocket)...\n");

    const overallStart = Date.now();

    // 0. Create clients and measure WebSocket connection time
    console.log("--- WebSocket Connection ---");
    const wsStart = Date.now();

    const publicClient = createPublicClient({
        chain: abstractZksyncOsTestnet,
        transport: webSocket("wss://zksync-os-testnet-abstract.zksync.dev"),
    });

    const walletClient = createWalletClient({
        chain: abstractZksyncOsTestnet,
        transport: webSocket("wss://zksync-os-testnet-abstract.zksync.dev"),
        account: wallet,
    });

    // Make first call to establish connection
    await publicClient.getBlockNumber();
    const wsEnd = Date.now();
    console.log(`WebSocket connection established: ${wsEnd - wsStart}ms`);
    console.log(`  -> Connection is persistent and reused for all subsequent calls\n`);

    // 1. Get initial state - measure each RPC separately (10 times each)
    console.log("--- Setup RPCs (10 iterations each) ---");

    const nonceTimes: number[] = [];
    let nonce: number = 0;
    for (let i = 0; i < 10; i++) {
        const t0 = Date.now();
        nonce = await publicClient.getTransactionCount({ address: wallet.address });
        const t1 = Date.now();
        nonceTimes.push(t1 - t0);
    }
    const nonceStats = calculateStats(nonceTimes);
    console.log(`getTransactionCount: min=${nonceStats.min}ms, max=${nonceStats.max}ms, avg=${nonceStats.avg}ms all=${JSON.stringify(nonceTimes)}`);
    console.log(`  -> RPC: eth_getTransactionCount to get next nonce for account\n`);

    const gasTimes: number[] = [];
    let gas: bigint = 0n;
    for (let i = 0; i < 10; i++) {
        const t0 = Date.now();
        gas = await publicClient.estimateGas({
            to: wallet.address,
            value: parseEther("0.001"),
            account: wallet,
        });
        const t1 = Date.now();
        gasTimes.push(t1 - t0);
    }
    const gasStats = calculateStats(gasTimes);
    console.log(`estimateGas: min=${gasStats.min}ms, max=${gasStats.max}ms, avg=${gasStats.avg}ms all=${gasTimes}`);
    console.log(`  -> RPC: eth_estimateGas to simulate transaction and get gas limit\n`);

    const feesTimes: number[] = [];
    let fees: any;
    for (let i = 0; i < 10; i++) {
        const t0 = Date.now();
        fees = await publicClient.estimateFeesPerGas();
        const t1 = Date.now();
        feesTimes.push(t1 - t0);
    }
    const feesStats = calculateStats(feesTimes);
    console.log(`estimateFeesPerGas: min=${feesStats.min}ms, max=${feesStats.max}ms, avg=${feesStats.avg}ms`);
    console.log(`  -> RPC: eth_feeHistory + eth_gasPrice to calculate maxFeePerGas and maxPriorityFeePerGas\n`);

    const blockTimes: number[] = [];
    let startBlock: bigint = 0n;
    for (let i = 0; i < 10; i++) {
        const t0 = Date.now();
        startBlock = await publicClient.getBlockNumber();
        const t1 = Date.now();
        blockTimes.push(t1 - t0);
    }
    const blockStats = calculateStats(blockTimes);
    console.log(`getBlockNumber: min=${blockStats.min}ms, max=${blockStats.max}ms, avg=${blockStats.avg}ms all=${blockTimes}`);
    console.log(`  -> RPC: eth_blockNumber to get current block height\n`);

    // 2. Send transaction
    console.log("--- Send Transaction ---");
    const sendStart = Date.now();
    const hash = await walletClient.sendTransaction({
        to: wallet.address,
        value: parseEther("0.001"),
        account: wallet,
        gas,
        maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
        maxFeePerGas: fees.maxFeePerGas,
        nonce,
    });
    const sendEnd = Date.now();
    const sendTime = sendEnd - sendStart;
    console.log(`sendTransaction: ${sendTime}ms`);
    console.log(`  -> RPC: eth_sendRawTransaction to broadcast signed transaction to network`);
    console.log(`  -> Hash: ${hash}\n`);

    // 3. Wait for confirmation
    console.log("--- Wait for Confirmation ---");
    const waitStart = Date.now();
    const receipt = await publicClient.waitForTransactionReceipt({
        hash,
        timeout: 60_000,
    });
    const waitEnd = Date.now();
    const confirmationTime = waitEnd - waitStart;
    console.log(`waitForTransactionReceipt: ${confirmationTime}ms`);
    console.log(`  -> RPC: Polls eth_getTransactionReceipt until transaction is mined`);
    console.log(`  -> Block: ${receipt.blockNumber}`);
    console.log(`  -> Status: ${receipt.status === "success" ? "success" : "failed"}\n`);

    // 4. Get block details (10 times)
    console.log("--- Get Block Details (10 iterations) ---");
    const getBlockTimes: number[] = [];
    let block: any;
    for (let i = 0; i < 10; i++) {
        const t0 = Date.now();
        block = await publicClient.getBlock({
            blockNumber: receipt.blockNumber,
        });
        const t1 = Date.now();
        getBlockTimes.push(t1 - t0);
    }
    const getBlockStats = calculateStats(getBlockTimes);
    console.log(`getBlock: min=${getBlockStats.min}ms, max=${getBlockStats.max}ms, avg=${getBlockStats.avg}ms`);
    console.log(`  -> RPC: eth_getBlockByNumber to get block timestamp and details\n`);

    const blockTimestampMs = Number(block.timestamp) * 1000;

    console.log("--- Summary ---");
    console.log(`Total end-to-end time: ${waitEnd - overallStart}ms`);
    console.log(`  Setup (4 RPCs): ${sendStart - overallStart}ms`);
    console.log(`  Send RPC latency: ${sendTime}ms (time for eth_sendRawTransaction to return)`);
    console.log(`  Confirmation wait: ${confirmationTime}ms (polling eth_getTransactionReceipt until mined)`);
    console.log(`  Blocks advanced: ${receipt.blockNumber - startBlock}`);
    console.log(`  Gas used: ${receipt.gasUsed}`);
    console.log(`\nNote: Block timestamp (${new Date(blockTimestampMs).toISOString()}) vs Local time (${new Date(sendStart).toISOString()})`);
    console.log(`      Clock skew between local machine and blockchain node: ${sendStart - blockTimestampMs}ms`);
}

if (require.main === module) {
    main().catch(console.error);
}
