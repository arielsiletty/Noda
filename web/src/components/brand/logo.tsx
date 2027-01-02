import Image from "next/image";

export function LogoMark({
  size = 28,
  className = "",
  priority = false,
}: {
  size?: number;
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src="/nodanoda.png"
      alt=""
      width={size}
      height={size}
      priority={priority}
      className={`shrink-0 object-contain ${className}`.trim()}
      style={{ width: size, height: size }}
    />
  );
}

export function LogoWordmark({
  className = "",
  size = 28,
  priority = false,
}: {
  className?: string;
  size?: number;
  priority?: boolean;
}) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`.trim()}>
      <LogoMark size={size} priority={priority} />
      <span className="text-lg font-semibold tracking-tight text-ink">
        Noda
      </span>
    </span>
  );
}
