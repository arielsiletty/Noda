import Image from "next/image";

export type StackItem = {
  key: "bnb" | "zama" | "usdc" | "openzeppelin" | "metamask";
  name: string;
  role: string;
  href: string;
  logo: string;
  fullBleed?: boolean;
};

export const STACK = {
  bnb: {
    key: "bnb",
    name: "BNB Chain",
    role: "Settlement chain",
    href: "https://www.bnbchain.org",
    logo: "/logos/bnb-chain.svg",
  },
  zama: {
    key: "zama",
    name: "Zama",
    role: "FHE encryption",
    href: "https://www.zama.ai",
    logo: "/logos/zama.svg",
    fullBleed: true,
  },
  usdc: {
    key: "usdc",
    name: "USDC",
    role: "Wrapped asset",
    href: "https://www.circle.com/usdc",
    logo: "/logos/usdc.svg",
  },
  openzeppelin: {
    key: "openzeppelin",
    name: "OpenZeppelin",
    role: "Confidential contracts",
    href: "https://www.openzeppelin.com",
    logo: "/logos/openzeppelin.svg",
  },
  metamask: {
    key: "metamask",
    name: "MetaMask",
    role: "Wallet connection",
    href: "https://metamask.io",
    logo: "/logos/metamask.svg",
  },
} as const satisfies Record<string, StackItem>;

export const STACK_ITEMS: readonly StackItem[] = [
  STACK.bnb,
  STACK.zama,
  STACK.usdc,
  STACK.openzeppelin,
  STACK.metamask,
];

export function StackLogo({
  item,
  size = 32,
  className = "",
}: {
  item: StackItem;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 overflow-hidden rounded-full border border-rule bg-surface ${className}`.trim()}
      style={{ width: size, height: size }}
    >
      <Image
        src={item.logo}
        alt=""
        width={size}
        height={size}
        unoptimized
        className={
          item.fullBleed
            ? "size-full object-cover"
            : "size-full object-contain p-[18%]"
        }
      />
    </span>
  );
}
