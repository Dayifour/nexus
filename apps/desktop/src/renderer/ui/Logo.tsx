// Marque Nexus AI : quatre nœuds reliés en « N » (agents orchestrés). Même dessin que l'icône de l'application
// (apps/desktop/assets/icon.svg), identique dans les deux thèmes.
export function Logo({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className ? `logo ${className}` : "logo"}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role="img"
      aria-label="Nexus AI"
    >
      <rect width="32" height="32" rx="7.2" fill="#16181d" />
      <rect
        x="0.25"
        y="0.25"
        width="31.5"
        height="31.5"
        rx="7"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.1"
        strokeWidth="0.5"
      />
      <path
        d="M10 22V10l12 12V10"
        fill="none"
        stroke="#ebecef"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="10" cy="22" r="2.4" fill="#ebecef" />
      <circle cx="10" cy="10" r="2.4" fill="#ebecef" />
      <circle cx="22" cy="22" r="2.4" fill="#ebecef" />
      <circle cx="22" cy="10" r="2.4" fill="#2f6fea" />
    </svg>
  );
}

/** Glyphe seul, monochrome (couleur courante) : filigrane des zones vides. */
export function LogoMark({ size = 48, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="6 6 20 20" aria-hidden>
      <path
        d="M10 22V10l12 12V10"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="10" cy="22" r="2.4" fill="currentColor" />
      <circle cx="10" cy="10" r="2.4" fill="currentColor" />
      <circle cx="22" cy="22" r="2.4" fill="currentColor" />
      <circle cx="22" cy="10" r="2.4" fill="currentColor" />
    </svg>
  );
}
