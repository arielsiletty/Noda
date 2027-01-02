import {
  createPublicClient,
  custom,
  getContract,
  HttpRequestError,
  RpcRequestError,
  type Address,
  type Transport,
} from "viem";
import { bscTestnet } from "viem/chains";
import { councilAbi } from "./abis/council";
import { nodaTokenAbi } from "./abis/nodaToken";
import { usdcMockAbi } from "./abis/usdcMock";
import { requireContractAddress } from "./addresses";

export const BSC_TESTNET_ID = 97 as const;
export const BSC_TESTNET_RPC_FALLBACK =
  "https://bsc-testnet-rpc.publicnode.com";
export const BSC_TESTNET_RPC_SECONDARY = "https://bsc-testnet.bnbchain.org";
const RECENT_LOG_LOOKBACK_BLOCKS = 10_000n;
const LOG_FLOOR_CACHE_MS = 30_000;
const RPC_TIMEOUT_MS = 20_000;

export function getBscTestnetRpcUrl(): string {
  return (
    process.env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL || BSC_TESTNET_RPC_FALLBACK
  );
}

let rpcId = 0;

async function rpcRequest(
  url: string,
  method: string,
  params: readonly unknown[],
): Promise<unknown> {
  const body = { method, params };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RPC_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, ...body }),
      signal: controller.signal,
    });
    let payload: {
      result?: unknown;
      error?: { code?: unknown; message?: unknown; data?: unknown };
    };
    try {
      payload = await response.json();
    } catch {
      throw new HttpRequestError({
        body,
        url,
        status: response.status,
        details: "RPC response was not valid JSON.",
      });
    }
    if (payload.error) {
      throw new RpcRequestError({
        body,
        url,
        status: response.status,
        error: {
          code:
            typeof payload.error.code === "number"
              ? payload.error.code
              : -32603,
          message:
            typeof payload.error.message === "string"
              ? payload.error.message
              : "RPC request failed.",
          data: payload.error.data,
        },
      });
    }
    if (!response.ok) {
      throw new HttpRequestError({
        body,
        url,
        status: response.status,
      });
    }
    return payload.result;
  } catch (error) {
    if (error instanceof RpcRequestError || error instanceof HttpRequestError) {
      throw error;
    }
    throw new HttpRequestError({
      body,
      url,
      cause: error instanceof Error ? error : undefined,
      details: error instanceof Error ? error.message : String(error),
    });
  } finally {
    clearTimeout(timer);
  }
}

function errorText(error: unknown): string {
  if (error instanceof RpcRequestError) {
    return `${error.details ?? ""} ${error.shortMessage ?? ""} ${
      error.message
    }`.toLowerCase();
  }
  return error instanceof Error ? error.message.toLowerCase() : "";
}

function isHistoryRangeError(error: unknown): boolean {
  if (!(error instanceof RpcRequestError)) return false;
  if (error.code === 4444 || error.code === -32005) return true;
  return /pruned history|limit exceeded|response size exceeded|maximum allowed number of requested blocks|ranges over .* blocks|cu limit exceeded|not available for unregistered/.test(
    errorText(error),
  );
}

function isRetryableProviderError(error: unknown): boolean {
  if (error instanceof HttpRequestError) return true;
  if (!(error instanceof RpcRequestError)) return false;
  return (
    error.code === -32005 ||
    error.code === -32029 ||
    error.code === 429 ||
    /rate limit|too many requests|timeout|temporarily unavailable|limit exceeded/.test(
      errorText(error),
    )
  );
}

function parseBlockNumber(value: unknown): bigint | null {
  if (typeof value === "string") {
    if (/^0x[0-9a-fA-F]+$/.test(value)) return BigInt(value);
    if (/^\d+$/.test(value)) return BigInt(value);
  }
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return BigInt(value);
  }
  return null;
}

export function createResilientRpcTransport(
  urls: readonly string[],
): Transport {
  const candidates = Array.from(new Set(urls.filter(Boolean)));
  let floorCache: { value: bigint; expiresAt: number } | null = null;
  let floorInFlight: Promise<bigint> | null = null;

  function cachedFloor(): bigint | null {
    if (floorCache && floorCache.expiresAt > Date.now()) {
      return floorCache.value;
    }
    return null;
  }

  async function resolveLogFloor(): Promise<bigint> {
    const cached = cachedFloor();
    if (cached !== null) return cached;
    if (floorInFlight) return floorInFlight;
    floorInFlight = (async () => {
      let latest: bigint | null = null;
      let lastError: unknown = null;
      for (const url of candidates) {
        try {
          const result = await rpcRequest(url, "eth_blockNumber", []);
          if (typeof result === "string" && /^0x[0-9a-fA-F]+$/.test(result)) {
            latest = BigInt(result);
            break;
          }
        } catch (error) {
          lastError = error;
        }
      }
      if (latest === null) {
        throw lastError ?? new Error("Could not read the latest block number.");
      }
      const floor =
        latest > RECENT_LOG_LOOKBACK_BLOCKS
          ? latest - RECENT_LOG_LOOKBACK_BLOCKS + 1n
          : 0n;
      floorCache = { value: floor, expiresAt: Date.now() + LOG_FLOOR_CACHE_MS };
      return floor;
    })();
    try {
      return await floorInFlight;
    } finally {
      floorInFlight = null;
    }
  }

  async function requestAcrossUrls(
    method: string,
    params: readonly unknown[],
    retryPredicate: (error: unknown) => boolean,
  ): Promise<unknown> {
    let lastError: unknown = null;
    for (const url of candidates) {
      try {
        return await rpcRequest(url, method, params);
      } catch (error) {
        lastError = error;
        if (!retryPredicate(error)) throw error;
      }
    }
    throw lastError ?? new Error("No RPC endpoint configured.");
  }

  async function requestLogs(params: readonly unknown[]): Promise<unknown> {
    const rawFilter = params[0];
    const filter =
      rawFilter && typeof rawFilter === "object"
        ? (rawFilter as Record<string, unknown>)
        : null;
    const fromBlock = parseBlockNumber(filter?.fromBlock);
    const toBlock = parseBlockNumber(filter?.toBlock);
    if (!filter || fromBlock === null || toBlock === null) {
      return requestAcrossUrls("eth_getLogs", params, (error) => {
        return isHistoryRangeError(error) || isRetryableProviderError(error);
      });
    }

    const knownFloor = cachedFloor();
    if (knownFloor !== null && toBlock < knownFloor) return [];

    let lastError: unknown = null;
    let sawHistoryError = false;
    for (const url of candidates) {
      try {
        return await rpcRequest(url, "eth_getLogs", params);
      } catch (error) {
        lastError = error;
        if (isHistoryRangeError(error)) {
          sawHistoryError = true;
        } else if (!isRetryableProviderError(error)) {
          throw error;
        }
      }
    }

    if (!sawHistoryError) throw lastError;

    const floor = await resolveLogFloor();
    if (toBlock < floor) return [];
    if (fromBlock < floor) {
      const clamped = {
        ...filter,
        fromBlock: `0x${floor.toString(16)}`,
      };
      return requestAcrossUrls(
        "eth_getLogs",
        [clamped, ...params.slice(1)],
        (error) =>
          isHistoryRangeError(error) || isRetryableProviderError(error),
      );
    }
    throw lastError;
  }

  return custom({
    async request({ method, params }) {
      const requestParams = params ?? [];
      if (method === "eth_getLogs") {
        return requestLogs(requestParams);
      }
      return requestAcrossUrls(method, requestParams, isRetryableProviderError);
    },
  });
}

export function getBscTestnetTransport(): Transport {
  const primary = getBscTestnetRpcUrl();
  const urls = [primary];
  if (primary !== BSC_TESTNET_RPC_FALLBACK) {
    urls.push(BSC_TESTNET_RPC_FALLBACK);
  }
  if (primary !== BSC_TESTNET_RPC_SECONDARY) {
    urls.push(BSC_TESTNET_RPC_SECONDARY);
  }
  return createResilientRpcTransport(urls);
}

export const publicClient = createPublicClient({
  chain: bscTestnet,
  transport: getBscTestnetTransport(),
});

export function getNodaTokenContract(
  address: Address = requireContractAddress("nodaToken"),
) {
  return getContract({
    address,
    abi: nodaTokenAbi,
    client: publicClient,
  });
}

export function getCouncilContract(
  address: Address = requireContractAddress("council"),
) {
  return getContract({
    address,
    abi: councilAbi,
    client: publicClient,
  });
}

export function getUsdcMockContract(
  address: Address = requireContractAddress("usdcMock"),
) {
  return getContract({
    address,
    abi: usdcMockAbi,
    client: publicClient,
  });
}
