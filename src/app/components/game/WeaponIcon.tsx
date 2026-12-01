/** Flat blocky weapon silhouettes matching the voxel blaster models. */
export default function WeaponIcon({
  weaponKey,
  className = "",
  title,
}: {
  weaponKey: string;
  className?: string;
  title?: string;
}) {
  const common = {
    viewBox: "0 0 64 24",
    className,
    fill: "currentColor",
    role: "img",
    "aria-label": title ?? weaponKey,
  } as const;
  switch (weaponKey) {
    case "pistol":
      return (
        <svg {...common}>
          <path d="M14 5h30v7H30l-2 3h-6l-2 7h-8l3-10h-3z" />
          <rect x="44" y="7" width="6" height="3" />
          <rect x="22" y="12" width="5" height="4" opacity=".6" />
        </svg>
      );
    case "knife": // shotgun
      return (
        <svg {...common}>
          <path d="M2 9h10l4-3h40v4h4v4H38l-4 3H22l-4 6h-8l3-7H2z" />
          <rect x="30" y="14" width="10" height="3" opacity=".6" />
        </svg>
      );
    case "sniper":
      return (
        <svg {...common}>
          <path d="M1 10h12l3-2h44v3H38v3h-8l-3 3h-6l-3 6h-7l3-7H1z" />
          <rect x="20" y="3" width="16" height="4" rx="1" />
          <rect x="26" y="7" width="3" height="2" />
        </svg>
      );
    default: // rifle
      return (
        <svg {...common}>
          <path d="M2 8h10l3-2h33v3h10v3H48v3H34l-3 2v6h-7v-5h-4l-4 6H8l4-8H2z" />
          <rect x="22" y="3" width="10" height="3" />
          <rect x="34" y="15" width="6" height="7" opacity=".7" />
        </svg>
      );
  }
}
