export function LogoMark({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <circle cx="32" cy="32" r="31" fill="#0f4d3a" />
      <circle cx="32" cy="32" r="27" fill="none" stroke="#e2c275" strokeWidth="1.5" />
      <g fill="#e2c275">
        <path d="M32 14c4 6 5 12 0 22-5-10-4-16 0-22z" />
        <path d="M32 36c-3-8-9-13-16-14 1 8 7 14 16 14z" opacity=".9" />
        <path d="M32 36c3-8 9-13 16-14-1 8-7 14-16 14z" opacity=".9" />
        <path d="M18 42h28c-2 4-8 7-14 7s-12-3-14-7z" />
      </g>
    </svg>
  )
}

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span className="leading-none">
        <span className={`block font-display text-xl font-semibold sm:text-2xl ${light ? 'text-cream-50' : 'text-emerald-900'}`}>
          Taste of Serendip
        </span>
        <span className={`hidden text-[10px] uppercase tracking-[0.25em] sm:block ${light ? 'text-gold-400' : 'text-gold-600'}`}>
          Sri Lankan Kitchen · Glasgow
        </span>
      </span>
    </span>
  )
}

/** Decorative placeholder shown until a real food photo is uploaded in the admin dashboard. */
export function DishPlaceholder({ name, className = '' }: { name: string; className?: string }) {
  return (
    <div className={`pattern-bg relative flex items-center justify-center overflow-hidden ${className}`}>
      <div className="flex flex-col items-center text-center">
        <LogoMark className="h-12 w-12 opacity-90" />
        <span className="mt-2 px-4 font-display text-lg italic text-gold-300/90">{name}</span>
      </div>
    </div>
  )
}
