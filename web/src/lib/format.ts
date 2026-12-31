import { formatUnits, parseUnits } from "viem";

export const USDC_DECIMALS = 6;

export type FormatTokenAmountOptions = {
  decimals?: number;
  maxFractionDigits?: number;
  trimTrailingZeros?: boolean;
  useGrouping?: boolean;
};

function groupWholePart(value: string): string {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatTokenAmount(
  value: bigint | string,
  {
    decimals = USDC_DECIMALS,
    maxFractionDigits = decimals,
    trimTrailingZeros = true,
    useGrouping = true,
  }: FormatTokenAmountOptions = {},
): string {
  const raw = formatUnits(BigInt(value), decimals);
  const negative = raw.startsWith("-");
  const unsigned = negative ? raw.slice(1) : raw;
  const [whole, fraction = ""] = unsigned.split(".");
  const limited = fraction.slice(0, Math.max(0, maxFractionDigits));
  const trimmed = trimTrailingZeros ? limited.replace(/0+$/, "") : limited;
  const groupedWhole = useGrouping ? groupWholePart(whole) : whole;
  const result =
    trimmed.length > 0 ? `${groupedWhole}.${trimmed}` : groupedWhole;
  return negative && result !== "0" ? `-${result}` : result;
}

export function formatUsdc(
  value: bigint | string,
  options: Omit<FormatTokenAmountOptions, "decimals"> = {},
): string {
  return formatTokenAmount(value, { ...options, decimals: USDC_DECIMALS });
}

export function parseTokenAmount(
  value: string,
  decimals = USDC_DECIMALS,
): bigint {
  return parseUnits(value, decimals);
}

export function parseUsdc(value: string): bigint {
  return parseTokenAmount(value, USDC_DECIMALS);
}

export function truncateHex(value: string, head = 6, tail = 4) {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

export function truncateAddress(address: string, head = 6, tail = 4) {
  return truncateHex(address, head, tail);
}

export function formatHandle(
  handle: string | null | undefined,
  head = 6,
  tail = 4,
) {
  if (!handle || /^0x0+$/i.test(handle)) return "No handle yet";
  return truncateHex(handle, head, tail);
}

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
});

export function formatDate(value: Date | number): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  return dateTimeFormatter.format(date);
}

export function formatTimestamp(seconds: number | bigint): string {
  return formatDate(Number(seconds) * 1000);
}
