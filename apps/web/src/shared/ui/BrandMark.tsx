/**
 * Pleiad Canvas geometric brand mark:
 * Combines a Swiss-grid P-monogram / studio viewfinder artboard with a
 * decoupled layer tile and a signature violet Pleiad accent node.
 */
export function BrandMark({
  size = 32,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="9" fill="#1A1918" />
      <rect x="7" y="7" width="5.5" height="18" rx="2.75" fill="#FFFFFF" />
      <rect x="14.5" y="7" width="10.5" height="10.5" rx="3.2" fill="#FFFFFF" />
      <circle cx="19.75" cy="12.25" r="2.35" fill="#1A1918" />
      <rect x="14.5" y="19.5" width="5.5" height="5.5" rx="2" fill="#FFFFFF" fillOpacity="0.34" />
      <circle cx="22.5" cy="22.25" r="2.75" fill="#8B72FF" />
    </svg>
  );
}
