export function ScreenHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-4xl">
        {title}
      </h1>
      <p className="max-w-2xl text-base text-ink-muted">{description}</p>
    </div>
  );
}
