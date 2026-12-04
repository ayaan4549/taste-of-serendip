/** Round brand emblem (island and spices from the logo) on a cream disc, for placeholders and decoration. */
export function LogoMark({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-cream-50 ring-2 ring-gold-400/70 ${className}`} aria-hidden="true">
      <img src="/logo-emblem.webp" alt="" className="w-[78%]" loading="lazy" />
    </span>
  )
}

/** Header logo: the island-and-spices emblem from the brand logo, with the name set beside it so it stays readable. */
export function Logo({ light = false, size = 'md' }: { light?: boolean; size?: 'md' | 'lg' }) {
  if (size === 'lg') {
    // Full brand logo. On dark backgrounds it sits on a cream panel so the green lettering stays readable.
    const img = (
      <picture>
        <source srcSet="/logo-header.webp" type="image/webp" />
        <img src="/logo-header.png" alt="Taste of Serendip" width={360} height={287} className="h-32 w-auto sm:h-36" />
      </picture>
    )
    return light ? <span className="inline-flex rounded-2xl bg-cream-50 px-3 py-2 shadow-card">{img}</span> : <span className="inline-flex">{img}</span>
  }
  return (
    <span className={`flex items-center gap-2 ${light ? 'rounded-xl bg-cream-50 px-2 py-1' : ''}`}>
      <picture>
        <source srcSet="/logo-emblem.webp" type="image/webp" />
        <img src="/logo-emblem.png" alt="" width={296} height={200} className="h-11 w-auto sm:h-14" />
      </picture>
      <span className="leading-none">
        <span className="block font-display text-[13px] font-semibold text-emerald-900 sm:text-sm">Taste of</span>
        <span className="block font-display text-2xl font-bold text-emerald-900 sm:text-[28px]"><span className="text-gold-500">S</span>erendip</span>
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
