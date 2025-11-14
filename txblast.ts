import {
    createPublicClient,
    createWalletClient,
    defineChain,
    Hash,
    http,
    nonceManager,
    parseEther,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import dotenv from "dotenv";

dotenv.config();

class Stopwatch {
    private startTime: number;
    private endTime: number;

    constructor() {
        this.startTime = Date.now();
        this.endTime = 0;
    }

    start() {
        this.startTime = Date.now();
        this.endTime = 0;
    }

    stop() {
        this.endTime = Date.now();
        return this.endTime - this.startTime;
    }

    reset() {
        this.startTime = 0;
        this.endTime = 0;
    }

    restart() {
        const elapsedTime = this.getElapsedTime();
        this.startTime = Date.now();
        this.endTime = 0;
        return elapsedTime;
    }

    getElapsedTime() {
        if (this.startTime === 0) {
            return 0;
        }
        if (this.endTime === 0) {
            return Date.now() - this.startTime;
        }
        return this.endTime - this.startTime;
    }
}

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
            http: ["https://zksync-os-testnet-abstract.zksync.dev"],
        },
        public: {
            http: ["https://zksync-os-testnet-abstract.zksync.dev"],
        },
    },
    blockTime: 200,
    testnet: true,
    contracts: {
        multicall3: {
            address: "0xcA11bde05977b3631167028862bE2a173976CA11",
            blockCreated: 745,
        },
    },
});

const publicClient = createPublicClient({
    chain: abstractZksyncOsTestnet,
    transport: http("https://zksync-os-testnet-abstract.zksync.dev"),
});

const wallet = privateKeyToAccount(process.env.PK! as `0x${string}`, {
    nonceManager: nonceManager,
});

async function main() {
    const rpcLatencies: number[] = [];
    const txSendTimes: Map<Hash, number> = new Map();

    try {
        const gas = await publicClient.estimateGas({
            to: wallet.address,
            value: parseEther("1"),
            account: wallet,
        });

        let nonce =
            (await publicClient.getTransactionCount({
                address: wallet.address,
            })) ?? 0;

        const { maxFeePerGas, maxPriorityFeePerGas } =
            await publicClient.estimateFeesPerGas();

        const walletClient = createWalletClient({
            chain: abstractZksyncOsTestnet,
            transport: http("https://zksync-os-testnet-abstract.zksync.dev", {
                fetchFn: async (url, options) => {
                    console.log(options?.body);
                    const startTime = Date.now();
                    const response = await fetch(url, options);
                    const elapsedTime = Date.now() - startTime;
                    rpcLatencies.push(elapsedTime);
                    console.log(`Fetch time: ${elapsedTime}ms`);
                    return response;
                },
            }),
            account: wallet,
        });

        const block = await publicClient.getBlock();

        const startBlock = block.number;
        const blastStartTime = Date.now();

        const txs: Promise<Hash>[] = [];

        for (let i = 0; i < 100; i++) {
            const sendTime = Date.now();
            const txPromise = walletClient.sendTransaction({
                to: wallet.address,
                value: parseEther("1"),
                account: wallet,
                gas,
                maxPriorityFeePerGas,
                maxFeePerGas,
                nonce,
                block,
            }).then((hash) => {
                txSendTimes.set(hash, sendTime);
                return hash;
            });

            nonce++;
            txs.push(txPromise);
        }

        const hashes = await Promise.all(txs);
        const blastEndTime = Date.now();

        console.log(`\n--- Transaction Hashes ---`);
        for (const hash of hashes) {
            console.log(hash);
        }

        // Wait for transactions to be included
        console.log(`\nWaiting for transaction confirmations...`);
        await Promise.all(
            hashes.map((hash) =>
                publicClient.waitForTransactionReceipt({ hash, timeout: 60_000 })
            )
        );

        const endBlock = await publicClient.getBlockNumber();

        console.log(`\n--- Block Analysis ---`);
        console.log(`Block range: ${startBlock} to ${endBlock}`);

        const txInclusionTimes: number[] = [];
        const txToBlockMap: Map<Hash, bigint> = new Map();

        for (let i = startBlock; i <= endBlock; i++) {
            const block = await publicClient.getBlock({
                blockNumber: i,
                includeTransactions: false,
            });

            const ourTxsInBlock = hashes.filter((hash) =>
                block.transactions.includes(hash)
            );

            console.log(
                `Block ${i} has ${block.transactions.length} transactions (${ourTxsInBlock.length} ours)`
            );

            // Track which block each of our transactions ended up in
            for (const txHash of ourTxsInBlock) {
                txToBlockMap.set(txHash, block.number);
                const sendTime = txSendTimes.get(txHash);
                if (sendTime) {
                    const blockTimestampMs = Number(block.timestamp) * 1000;
                    const inclusionTime = blockTimestampMs - sendTime;
                    txInclusionTimes.push(inclusionTime);
                }
            }
        }

        // Calculate and display statistics
        console.log(`\n--- RPC Latency Statistics ---`);
        console.log(`Total RPC requests: ${rpcLatencies.length}`);
        console.log(`Min latency: ${Math.min(...rpcLatencies)}ms`);
        console.log(`Max latency: ${Math.max(...rpcLatencies)}ms`);
        console.log(`Average latency: ${(rpcLatencies.reduce((a, b) => a + b, 0) / rpcLatencies.length).toFixed(2)}ms`);
        const sortedLatencies = [...rpcLatencies].sort((a, b) => a - b);
        console.log(`Median latency: ${sortedLatencies[Math.floor(sortedLatencies.length / 2)]}ms`);

        console.log(`\n--- Transaction Statistics ---`);
        console.log(`Total transactions sent: ${hashes.length}`);
        console.log(`Total time to send all txs: ${blastEndTime - blastStartTime}ms`);
        console.log(`Transactions per second: ${(hashes.length / ((blastEndTime - blastStartTime) / 1000)).toFixed(2)}`);

        console.log(`\n--- Inclusion Time Statistics ---`);
        console.log(`Transactions included: ${txInclusionTimes.length}/${hashes.length}`);
        if (txInclusionTimes.length > 0) {
            console.log(`Min inclusion time: ${Math.min(...txInclusionTimes)}ms`);
            console.log(`Max inclusion time: ${Math.max(...txInclusionTimes)}ms`);
            console.log(`Average inclusion time: ${(txInclusionTimes.reduce((a, b) => a + b, 0) / txInclusionTimes.length).toFixed(2)}ms`);
            const sortedInclusion = [...txInclusionTimes].sort((a, b) => a - b);
            console.log(`Median inclusion time: ${sortedInclusion[Math.floor(sortedInclusion.length / 2)]}ms`);
        }

        console.log(`\n--- Block Distribution ---`);
        const blocksUsed = new Set(txToBlockMap.values());
        console.log(`Transactions spread across ${blocksUsed.size} blocks`);
        console.log(`Average txs per block: ${(hashes.length / blocksUsed.size).toFixed(2)}`);
    } catch (error) {
        console.error(error);
    }
}

if (require.main === module) {
    main();
}