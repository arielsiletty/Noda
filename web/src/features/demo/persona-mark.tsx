import type { ReactNode } from "react";
import type { PersonaAccent, PersonaDefinition } from "./personas";

const accentClasses: Record<PersonaAccent, string> = {
  brand: "text-brand-ink",
  deep: "text-brand-indigo",
  ink: "text-ink",
  muted: "text-ink-muted",
};

export function personaAccentClass(accent: PersonaAccent): string {
  return accentClasses[accent];
}

function PersonaGlyph({
  icon,
}: {
  icon: PersonaDefinition["icon"];
}): ReactNode {
  if (icon === "victim") {
    return (
      <>
        <circle cx="8" cy="5" r="2.5" />
        <path d="M3 13c0-2.8 2.2-4.5 5-4.5s5 1.7 5 4.5" />
      </>
    );
  }
  if (icon === "thief") {
    return (
      <>
        <path d="M2.5 6.5C4.3 5 6.1 4.3 8 4.3s3.7.7 5.5 2.2v2.8c0 2.4-2.3 4.2-5.5 4.2s-5.5-1.8-5.5-4.2V6.5z" />
        <path d="M5 8.2h1.5M9.5 8.2H11" />
      </>
    );
  }
  if (icon === "intermediary") {
    return (
      <>
        <rect x="2.5" y="3.5" width="4.5" height="3.5" />
        <rect x="9" y="9" width="4.5" height="3.5" />
        <path d="M7 5.2h1.5v5.6H9" />
      </>
    );
  }
  return (
    <>
      <path d="M2.5 5.5L8 2.5l5.5 3" />
      <path d="M4 6.5v5M8 6.5v5M12 6.5v5M2.5 13h11" />
    </>
  );
}

export function PersonaMark({
  persona,
  className = "",
}: {
  persona: PersonaDefinition;
  className?: string;
}) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={`${personaAccentClass(persona.accent)} ${className}`.trim()}
    >
      <PersonaGlyph icon={persona.icon} />
    </svg>
  );
}
