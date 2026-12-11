export default function BrandLogo({ size = 26 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="brand-logo"
    >
      <path d="M8 5h8c.7-.7 1.8-1 3-1c1.5 0 2 1.5 2 3v4c0 1.6-.8 3-2 3l-3 5c-.6 1-1.4 2-3 2h-2c-1.6 0-2.4-1-3-2l-3-5c-1.2 0-2-1.4-2-3V7c0-1.5.5-3 2-3c1.2 0 2.3.3 3 1" />
    </svg>
  )
}
