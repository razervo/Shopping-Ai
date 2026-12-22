import React from 'react';
import shopmintLogo from '../assets/images/shopmint_emblem_icon_1797941005536.jpg';

interface BrandLogoProps {
  className?: string;
  title?: string;
  animated?: boolean;
}

/**
 * Refined 3D glossy ShopMint pictorial emblem fusing a sculpted shopping bag,
 * embossed geometric SM monogram ribbon, arching mint leaf handle, and warm
 * gold 4-point sparkle. When `animated` is true, adds subtle GPU-composited
 * float, diagonal specular gloss sheen, and staggered corner sparkle twinkles.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = 'w-9 h-9',
  title = 'ShopMint',
  animated = false,
}) => {
  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-[26%] shrink-0 select-none ${
        animated ? 'sm-logo-float' : 'transition-transform duration-200 hover:scale-[1.05]'
      } ${className}`}
    >
      <span className="relative w-full h-full rounded-[26%] overflow-hidden bg-gradient-to-br from-[#04261E] via-[#063B2F] to-[#0B6B53] shadow-md shadow-[#04261E]/35 ring-1 ring-white/20 block">
        <img
          src={shopmintLogo}
          alt={title}
          referrerPolicy="no-referrer"
          draggable={false}
          className="w-full h-full object-cover scale-[1.24] block"
        />

        {/* Animated diagonal glass specular sheen */}
        {animated && (
          <span
            aria-hidden="true"
            className="sm-logo-sheen pointer-events-none absolute -inset-y-4 -left-1/2 w-[45%] bg-gradient-to-r from-transparent via-white/40 to-transparent"
          />
        )}
      </span>

      {/* Live twinkling 4-point sparkles on animated hero/header lockups */}
      {animated && (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="sm-sparkle-1 pointer-events-none absolute -top-1 -right-1 w-[32%] h-[32%] min-w-[10px] min-h-[10px] drop-shadow-[0_0_5px_rgba(255,209,102,0.85)]"
          >
            <path
              d="M12 1.5L14.6 9.4L22.5 12L14.6 14.6L12 22.5L9.4 14.6L1.5 12L9.4 9.4L12 1.5Z"
              fill="#FFD166"
            />
          </svg>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="sm-sparkle-2 pointer-events-none absolute -bottom-0.5 -left-0.5 w-[22%] h-[22%] min-w-[8px] min-h-[8px] drop-shadow-[0_0_4px_rgba(168,240,220,0.8)]"
          >
            <path
              d="M12 1.5L14.6 9.4L22.5 12L14.6 14.6L12 22.5L9.4 14.6L1.5 12L9.4 9.4L12 1.5Z"
              fill="#D4FFF2"
            />
          </svg>
        </>
      )}
    </span>
  );
};

interface BrandWordmarkProps {
  /** 'auto' adapts for Light/Dark app chrome; 'dark' is crisp white+mint for emerald hero surfaces. */
  tone?: 'auto' | 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  animatedSparkle?: boolean;
  showSlogan?: boolean;
  className?: string;
}

/**
 * Two-tone ShopMint geometric wordmark matching our Nano Banana brand lockup:
 * bold rounded sans (`Plus Jakarta Sans` 800, tight tracking), "Shop" + "Mint"
 * contrast split, and a crisp warm-gold 4-point sparkle replacing the dot on `i`.
 */
export const BrandWordmark: React.FC<BrandWordmarkProps> = ({
  tone = 'auto',
  size = 'md',
  animatedSparkle = false,
  showSlogan = false,
  className = '',
}) => {
  const shopColor =
    tone === 'dark'
      ? 'text-white'
      : tone === 'light'
        ? 'text-[#063B2F]'
        : 'text-[#063B2F] dark:text-white';

  const mintColor =
    tone === 'dark'
      ? 'text-[#5FD1B6]'
      : tone === 'light'
        ? 'text-[#0FA97C]'
        : 'text-[#0FA97C] dark:text-[#5FD1B6]';

  const sloganColor =
    tone === 'dark'
      ? 'text-[#A8F0DC]'
      : tone === 'light'
        ? 'text-[#4E635D]'
        : 'text-[#4E635D] dark:text-[#9CA7B5]';

  const sizeClasses =
    size === 'lg'
      ? 'text-2xl sm:text-[26px]'
      : size === 'sm'
        ? 'text-[17px]'
        : 'text-lg';

  return (
    <span className={`inline-flex flex-col leading-none select-none ${className}`}>
      <span className={`font-extrabold tracking-[-0.03em] whitespace-nowrap leading-none ${sizeClasses}`}>
        <span className="sr-only">ShopMint</span>
        <span aria-hidden="true" className="inline-flex items-baseline">
          <span className={shopColor}>Shop</span>
          <span className={mintColor}>
            M
            <span className="relative inline-block">
              &#x0131;
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className={`pointer-events-none absolute -top-[0.14em] left-1/2 -translate-x-1/2 w-[0.44em] h-[0.44em] ${
                  animatedSparkle
                    ? 'sm-i-sparkle drop-shadow-[0_0_5px_rgba(255,209,102,0.75)]'
                    : ''
                }`}
              >
                <path
                  d="M12 1L14.8 9.2L23 12L14.8 14.8L12 23L9.2 14.8L1 12L9.2 9.2L12 1Z"
                  fill="#FFD166"
                />
              </svg>
            </span>
            nt
          </span>
        </span>
      </span>
      {showSlogan && (
        <span className={`text-xs font-semibold tracking-wide mt-1 ${sloganColor}`}>
          Shop fast, shop smart.
        </span>
      )}
    </span>
  );
};
