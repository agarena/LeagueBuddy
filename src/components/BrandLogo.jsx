export default function BrandLogo({ size = 30 }) {
  return (
    <svg className="brand-logo" width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
      <defs>
        <linearGradient id="cd-brand-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4fe3c1" />
          <stop offset="0.55" stopColor="#87efe0" />
          <stop offset="1" stopColor="#e8b86a" />
        </linearGradient>
      </defs>
      <polygon points="18,1.5 32.5,9.5 32.5,26.5 18,34.5 3.5,26.5 3.5,9.5" fill="rgba(79,227,193,0.06)" stroke="url(#cd-brand-grad)" strokeWidth="1.4" />
      <polygon points="18,7 27,12.2 27,23.8 18,29 9,23.8 9,12.2" fill="none" stroke="rgba(232,184,106,0.4)" strokeWidth="0.9" />
      <path d="M12.5 23.5V12.5h3.4v8.6h5.2v2.4h-8.6Z" fill="url(#cd-brand-grad)" />
      <path d="M22.2 12.5h2.7l-2.1 4.2 2.3 6.8h-2.8l-1.3-4.2 1.2-6.8Z" fill="rgba(232,184,106,0.8)" />
    </svg>
  )
}
