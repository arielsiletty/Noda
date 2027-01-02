import { afterEach, describe, expect, it, vi } from "vitest";
import { createPublicClient } from "viem";
import { bscTestnet } from "viem/chains";
import { createResilientRpcTransport } from "./client";

const PRIMARY = "https://primary.example";
const SECONDARY = "https://secondary.example";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("createResilientRpcTransport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns an empty log array for ranges below the recent fallback window", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = JSON.parse(String(init?.body)) as {
          id: number;
          method: string;
        };
        calls.push({ url, method: body.method });
        if (body.method === "eth_blockNumber") {
          return jsonResponse({
            jsonrpc: "2.0",
            id: body.id,
            result: "0x186a0",
          });
        }
        if (body.method === "eth_getLogs") {
          if (url === SECONDARY) {
            return jsonResponse({
              jsonrpc: "2.0",
              id: body.id,
              error: { code: -32005, message: "limit exceeded" },
            });
          }
          return jsonResponse({
            jsonrpc: "2.0",
            id: body.id,
            error: { code: 4444, message: "pruned history unavailable" },
          });
        }
        throw new Error(`Unexpected method ${body.method}`);
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = createPublicClient({
      chain: bscTestnet,
      transport: createResilientRpcTransport([PRIMARY, SECONDARY]),
    });

    const logs = await client.request({
      method: "eth_getLogs",
      params: [
        {
          address: "0x0000000000000000000000000000000000000001",
          fromBlock: "0x64",
          toBlock: "0x74",
        },
      ],
    });

    expect(logs).toEqual([]);
    expect(calls.map((call) => call.method)).toEqual([
      "eth_getLogs",
      "eth_getLogs",
      "eth_blockNumber",
    ]);
  });

  it("clamps overlapping log ranges to the recent window", async () => {
    const calls: Array<{ url: string; method: string; fromBlock?: string }> =
      [];
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = JSON.parse(String(init?.body)) as {
          id: number;
          method: string;
          params?: Array<Record<string, unknown>>;
        };
        calls.push({
          url,
          method: body.method,
          fromBlock: body.params?.[0]?.fromBlock as string | undefined,
        });
        if (body.method === "eth_blockNumber") {
          return jsonResponse({
            jsonrpc: "2.0",
            id: body.id,
            result: "0x186a0",
          });
        }
        if (body.method === "eth_getLogs") {
          const fromBlock = String(body.params?.[0]?.fromBlock ?? "0x0");
          if (BigInt(fromBlock) < 90_001n) {
            return jsonResponse({
              jsonrpc: "2.0",
              id: body.id,
              error: { code: 4444, message: "pruned history unavailable" },
            });
          }
          return jsonResponse({
            jsonrpc: "2.0",
            id: body.id,
            result: [
              {
                address: "0x0000000000000000000000000000000000000001",
                blockNumber: "0x15fec",
                data: "0x",
                logIndex: "0x0",
                removed: false,
                topics: [],
                transactionHash: `0x${"1".repeat(64)}`,
                transactionIndex: "0x0",
                blockHash: `0x${"2".repeat(64)}`,
              },
            ],
          });
        }
        throw new Error(`Unexpected method ${body.method}`);
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = createPublicClient({
      chain: bscTestnet,
      transport: createResilientRpcTransport([PRIMARY, SECONDARY]),
    });

    const logs = await client.request({
      method: "eth_getLogs",
      params: [
        {
          address: "0x0000000000000000000000000000000000000001",
          fromBlock: "0x14000",
          toBlock: "0x16000",
        },
      ],
    });

    expect(logs).toHaveLength(1);
    expect(calls.map((call) => call.method)).toEqual([
      "eth_getLogs",
      "eth_getLogs",
      "eth_blockNumber",
      "eth_getLogs",
    ]);
    expect(calls.at(-1)?.fromBlock).toBe("0x15f91");
  });
});
