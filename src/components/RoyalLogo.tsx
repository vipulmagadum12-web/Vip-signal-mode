interface RoyalLogoProps {
  size: 'hero' | 'mini';
}

/**
 * Renders the official VIP SIGNAL MODE Crown Logo extracted cleanly from the uploaded asset.
 * Preserves the exact native 456:334 aspect ratio with object-contain so the crown, laurels,
 * and banner never stretch, distort, or crop.
 */
export function RoyalLogo({ size }: RoyalLogoProps) {
  if (size === 'hero') {
    return (
      <div className="relative inline-flex items-center justify-center">
        {/* Soft golden atmospheric halo matching the uploaded crest */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-3 rounded-full bg-[radial-gradient(circle,rgba(212,175,55,0.42)_0%,rgba(23,58,122,0.16)_55%,transparent_75%)] blur-md"
        />
        <div className="relative inline-flex items-center justify-center rounded-[32px] bg-gradient-to-b from-[#E7C666] via-[#C69328] to-[#986B12] p-[2px] shadow-[0_14px_34px_-10px_rgba(16,38,82,0.52),0_0_24px_rgba(212,175,55,0.3)]">
          <div className="rounded-[30px] bg-gradient-to-b from-[#0E2450] to-[#081530] px-3 py-2">
            <img
              src="/assets/vip-crown-logo.png"
              alt="VIP SIGNAL MODE Official Crown Logo"
              className="block w-36 sm:w-44 aspect-[456/334] object-contain select-none"
              loading="eager"
              decoding="async"
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="shrink-0 inline-flex items-center justify-center rounded-full bg-gradient-to-b from-[#E7C666] via-[#C69328] to-[#986B12] p-[2px] shadow-[0_6px_18px_-6px_rgba(16,38,82,0.5)]">
      <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-full bg-[#091836] flex items-center justify-center p-1 overflow-hidden">
        <img
          src="/assets/vip-crown-logo.png"
          alt="VIP SIGNAL MODE Crest"
          className="block w-full aspect-[456/334] object-contain select-none"
          loading="eager"
          decoding="async"
        />
      </div>
    </div>
  );
}
