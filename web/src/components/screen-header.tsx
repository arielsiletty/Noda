export function ScreenHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl leading-tight font-semibold tracking-tight text-ink sm:text-3xl">
        {title}
      </h1>
      <p className="max-w-2xl text-sm text-ink-muted sm:text-base">
        {description}
      </p>
    </div>
  );
}
