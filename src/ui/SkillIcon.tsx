import { useId } from 'react';

export interface SkillIconProps {
  skillId: string;
  size?: number;
  dim?: boolean;
}

const OUTLINE = '#14121a';

function PlateBackdrop({ bgId, accent }: { bgId: string; accent: string }) {
  return (
    <>
      <rect
        x="1"
        y="1"
        width="34"
        height="34"
        rx="5.5"
        fill={`url(#${bgId})`}
        stroke={accent}
        strokeWidth="1.25"
        strokeOpacity="0.68"
      />
      <rect
        x="2.2"
        y="2.2"
        width="31.6"
        height="31.6"
        rx="4.4"
        fill="none"
        stroke="rgba(255,244,210,0.12)"
        strokeWidth="0.75"
      />
      <path
        d="M6.5 2.4 H29.5"
        stroke="rgba(255,250,235,0.28)"
        strokeWidth="0.9"
        strokeLinecap="round"
      />
      <path
        d="M3.5 16 C10 11, 26 11, 32.5 16 V6 C32.5 4.2 31.2 2.8 29.2 2.8 H6.8 C4.8 2.8 3.5 4.2 3.5 6 Z"
        fill="rgba(255,252,240,0.06)"
      />
      <rect
        x="1.8"
        y="1.8"
        width="32.4"
        height="32.4"
        rx="4.8"
        fill="none"
        stroke="rgba(0,0,0,0.38)"
        strokeWidth="0.7"
      />
    </>
  );
}

export function SkillIcon({ skillId, size = 32, dim = false }: SkillIconProps) {
  const uid = useId().replace(/:/g, '');
  const id = (name: string) => `sk-${uid}-${name}`;

  const renderEmblem = () => {
    switch (skillId) {
      case 'tactical_step':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#1c3b45" />
                <stop offset="100%" stopColor="#0f131a" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#6ce2f0" />
            <path d="M6 12 H15 M4 18 H18 M7 24 H14" stroke="#7ce8f5" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
            <path d="M16 11 L26 18 L16 25 L19 18 Z" fill="#a8f5ff" stroke={OUTLINE} strokeWidth="1.2" strokeLinejoin="round" />
          </>
        );
      case 'warlord_instinct':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#4f1c20" />
                <stop offset="100%" stopColor="#140d12" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#f0b64a" />
            <path d="M6 18 C10 11, 26 11, 30 18 C26 25, 10 25, 6 18 Z" fill="#3a161b" stroke="#f0b64a" strokeWidth="1.4" />
            <circle cx="18" cy="18" r="4.8" fill="#eb3b49" stroke={OUTLINE} strokeWidth="1" />
            <path d="M18 13.5 L19.4 18 L18 22.5 L16.6 18 Z" fill="#fff2cc" />
          </>
        );
      case 'mighty_strike':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#523018" />
                <stop offset="100%" stopColor="#140e12" />
              </radialGradient>
              <linearGradient id={id('steel')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ffe4b5" />
                <stop offset="50%" stopColor="#d97b29" />
                <stop offset="100%" stopColor="#6e2816" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#e88a35" />
            {/* Shockwave crack lines */}
            <path d="M5 27 L11 22 L9 30" fill="none" stroke="#ffcf70" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M24 23 L31 28 L25 29" fill="none" stroke="#ffcf70" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            {/* Shattered shield halves */}
            <path d="M11 19 L17 20 L15 28 L9 24 Z" fill="#5b6373" stroke={OUTLINE} strokeWidth="1.1" strokeLinejoin="round" />
            <path d="M21 19 L27 23 L22 29 L19 21 Z" fill="#464c59" stroke={OUTLINE} strokeWidth="1.1" strokeLinejoin="round" />
            {/* Descending heavy hammer / blade smash */}
            <path d="M18 5 L22 9 L19 19 L17 19 L14 9 Z" fill={`url(#${id('steel')})`} stroke={OUTLINE} strokeWidth="1.2" strokeLinejoin="round" />
            <circle cx="18" cy="21" r="3.2" fill="#fff2cc" opacity="0.88" />
          </>
        );
      case 'heavy_sweep':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#42362a" />
                <stop offset="100%" stopColor="#121017" />
              </radialGradient>
              <linearGradient id={id('blade')} x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#5e6473" />
                <stop offset="55%" stopColor="#c9d1de" />
                <stop offset="100%" stopColor="#ffad42" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#d4932a" />
            <path
              d="M5 24 C9 12, 20 8, 30 9 C24 14, 17 19, 10 28 Z"
              fill={`url(#${id('blade')})`}
              stroke={OUTLINE}
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <path d="M9 21 C14 14, 21 11, 28 11" fill="none" stroke="#fff6e0" strokeWidth="1.4" strokeLinecap="round" opacity="0.9" />
            <path d="M13 28 L29 19" stroke="#e88a35" strokeWidth="1.4" strokeLinecap="round" strokeDasharray="2 2" />
          </>
        );
      case 'crimson_cleave':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#4f1419" />
                <stop offset="100%" stopColor="#140b10" />
              </radialGradient>
              <linearGradient id={id('arc')} x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#8f1722" />
                <stop offset="55%" stopColor="#e83f44" />
                <stop offset="100%" stopColor="#ffd7a0" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#e83f44" />
            <path
              d="M7 27 C10 14, 19 8, 29 7 C22 14, 16 20, 11 29 Z"
              fill={`url(#${id('arc')})`}
              stroke={OUTLINE}
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <path
              d="M11 24 C15 17, 20 13, 27 10"
              fill="none"
              stroke="#fff1d6"
              strokeWidth="1.4"
              strokeLinecap="round"
              opacity="0.9"
            />
            <circle cx="24" cy="24" r="2.2" fill="#e83f44" stroke={OUTLINE} strokeWidth="0.9" />
            <circle cx="28" cy="19" r="1.4" fill="#ff9e8a" />
          </>
        );
      case 'fireball':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="55%" r="60%">
                <stop offset="0%" stopColor="#4f1c12" />
                <stop offset="100%" stopColor="#160f16" />
              </radialGradient>
              <linearGradient id={id('flame')} x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#b8201e" />
                <stop offset="48%" stopColor="#f0681f" />
                <stop offset="100%" stopColor="#ffd75e" />
              </linearGradient>
              <radialGradient id={id('core')} cx="45%" cy="48%" r="50%">
                <stop offset="0%" stopColor="#fff7cc" />
                <stop offset="55%" stopColor="#ffb336" />
                <stop offset="100%" stopColor="#d9411e" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#e86f2c" />
            {/* Ember comet trails */}
            <path d="M5 10 L13 17 L9 19 Z" fill="#f0681f" stroke={OUTLINE} strokeWidth="0.9" strokeLinejoin="round" />
            <path d="M12 5 L18 14 L14 15 Z" fill="#ffad33" stroke={OUTLINE} strokeWidth="0.8" strokeLinejoin="round" />
            <circle cx="8" cy="14" r="1.4" fill="#ffd75e" />
            <circle cx="11" cy="8" r="1.1" fill="#ff8c2e" />
            <circle cx="29" cy="10" r="1.2" fill="#ffad33" />
            {/* Outer blazing tongues */}
            <path
              d="M17 6 C22 10 27 12 28 19 C29 25 24 30 18 30 C11 30 7 25 8 19 C8.8 14 12 12 13 9 C14 11 15.5 11.5 17 6 Z"
              fill={`url(#${id('flame')})`}
              stroke={OUTLINE}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            {/* Inner hot fire orb */}
            <circle cx="18.5" cy="21" r="6.8" fill={`url(#${id('core')})`} stroke={OUTLINE} strokeWidth="1.1" />
            {/* Specular spark */}
            <path d="M16 17.5 C17.5 16 19.5 16 20.5 17" stroke="#fff9de" strokeWidth="1.2" fill="none" strokeLinecap="round" />
            <path d="M18.5 14 L19.8 18 L18.2 21 L16.8 18 Z" fill="#fff6bf" opacity="0.85" />
          </>
        );

      case 'breathless':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#163a47" />
                <stop offset="100%" stopColor="#10131b" />
              </radialGradient>
              <linearGradient id={id('lung')} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#b5faff" />
                <stop offset="55%" stopColor="#48c4d6" />
                <stop offset="100%" stopColor="#1e6880" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#58d5e5" />
            {/* Trachea */}
            <path d="M16.4 6 H19.6 V13 L18 14.5 L16.4 13 Z" fill="#a8e8f2" stroke={OUTLINE} strokeWidth="1.1" strokeLinejoin="round" />
            <path d="M15.8 8.5 H20.2 M15.8 11 H20.2" stroke={OUTLINE} strokeWidth="0.9" />
            {/* Left lung */}
            <path
              d="M16.5 12 C12 11.5 7.5 15.5 7 22 C6.6 26.8 9.2 29.2 12.8 28.2 C15.2 27.5 16.5 25.2 16.5 22.5 Z"
              fill={`url(#${id('lung')})`}
              stroke={OUTLINE}
              strokeWidth="1.35"
              strokeLinejoin="round"
            />
            {/* Right lung */}
            <path
              d="M19.5 12 C24 11.5 28.5 15.5 29 22 C29.4 26.8 26.8 29.2 23.2 28.2 C20.8 27.5 19.5 25.2 19.5 22.5 Z"
              fill={`url(#${id('lung')})`}
              stroke={OUTLINE}
              strokeWidth="1.35"
              strokeLinejoin="round"
            />
            {/* Frost mist breath waves */}
            <path d="M9.5 21 C11.5 19.5 13 21.5 14.5 20" stroke="#e4fdff" strokeWidth="1.2" fill="none" strokeLinecap="round" />
            <path d="M21.5 20 C23 21.5 24.5 19.5 26.5 21" stroke="#e4fdff" strokeWidth="1.2" fill="none" strokeLinecap="round" />
            <path d="M11 24.5 C12.5 23.5 14 25 15 24" stroke="#cff9ff" strokeWidth="1.1" fill="none" strokeLinecap="round" />
            <path d="M21 24 C22 25 23.5 23.5 25 24.5" stroke="#cff9ff" strokeWidth="1.1" fill="none" strokeLinecap="round" />
            {/* Frozen mist drops */}
            <circle cx="18" cy="29.5" r="1.5" fill="#9ef6ff" stroke={OUTLINE} strokeWidth="0.8" />
            <circle cx="11.5" cy="8.5" r="1.1" fill="#c7fbff" opacity="0.85" />
            <circle cx="24.5" cy="8.5" r="1.1" fill="#c7fbff" opacity="0.85" />
          </>
        );

      case 'breathless_attack':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="55%" cy="45%" r="60%">
                <stop offset="0%" stopColor="#4a1624" />
                <stop offset="100%" stopColor="#12101a" />
              </radialGradient>
              <linearGradient id={id('arc')} x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#a61e34" />
                <stop offset="52%" stopColor="#ff475a" />
                <stop offset="100%" stopColor="#fff0f2" />
              </linearGradient>
              <linearGradient id={id('blade')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="55%" stopColor="#cfd8e6" />
                <stop offset="100%" stopColor="#6c758a" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#ef4456" />
            {/* Sweeping crimson slash wave */}
            <path
              d="M5 27 C10 14 21 7 31 6 C24 11 16 19 11 29 Z"
              fill={`url(#${id('arc')})`}
              stroke={OUTLINE}
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            {/* Silver lightning blade */}
            <path
              d="M7 28 L12 22 L10 20 L29 7 L22 22 L18 20 L13 28 Z"
              fill={`url(#${id('blade')})`}
              stroke={OUTLINE}
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
            {/* Lightning crack */}
            <path
              d="M8 15 L14 14 L12 18 L21 15 L25 11"
              fill="none"
              stroke="#ffd4d8"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="M26 24 L29 22 L28 26 L31 28" fill="none" stroke="#ff6373" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="29" cy="7" r="1.8" fill="#ffffff" stroke="#ff475a" strokeWidth="0.9" />
          </>
        );

      case 'deflection':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="45%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#263647" />
                <stop offset="100%" stopColor="#11121a" />
              </radialGradient>
              <linearGradient id={id('steel')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f0f5fa" />
                <stop offset="50%" stopColor="#93a6b8" />
                <stop offset="100%" stopColor="#425161" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#95bcd9" />
            {/* Incoming deflected strike vector */}
            <path d="M5 10 L17 17" stroke="#e0584c" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M17 17 L10 29" stroke="#f5b342" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="2.5 2" />
            {/* Curved parrying steel arc */}
            <path
              d="M15 5 C25 8 30 18 24 30 C22 25 22 14 15 5 Z"
              fill={`url(#${id('steel')})`}
              stroke={OUTLINE}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path d="M18 8 C23.5 11.5 26 19 23.5 26" stroke="#ffffff" strokeWidth="1.1" fill="none" strokeLinecap="round" opacity="0.8" />
            {/* Deflection spark burst */}
            <path
              d="M18 17 L21 12 L20 17 L25 18 L20 19 L21 24 L18 19 L13 18 Z"
              fill="#fff3b0"
              stroke={OUTLINE}
              strokeWidth="0.9"
              strokeLinejoin="round"
            />
            <circle cx="18.5" cy="18" r="1.8" fill="#ffffff" />
          </>
        );

      case 'unyielding_will':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="48%" r="60%">
                <stop offset="0%" stopColor="#4a3717" />
                <stop offset="100%" stopColor="#141118" />
              </radialGradient>
              <linearGradient id={id('gold')} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#fff0a6" />
                <stop offset="50%" stopColor="#e6a82e" />
                <stop offset="100%" stopColor="#8f5914" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#f0be4d" />
            {/* Stone fracture cracks */}
            <path d="M4 28 L10 24 L13 26 M32 27 L25 23 L23 26 M6 10 L11 13 M30 11 L25 14" stroke="#6d6473" strokeWidth="1.2" fill="none" strokeLinecap="round" />
            {/* Golden iron crown */}
            <path
              d="M8 14 L11 7 L15.5 11.5 L18 6 L20.5 11.5 L25 7 L28 14 L26 17 H10 Z"
              fill={`url(#${id('gold')})`}
              stroke={OUTLINE}
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            {/* Unyielding heart core */}
            <path
              d="M18 30 C18 30 9.5 24.5 9.5 19.5 C9.5 16.5 12 15 14.5 15 C16.3 15 17.4 16 18 17.2 C18.6 16 19.7 15 21.5 15 C24 15 26.5 16.5 26.5 19.5 C26.5 24.5 18 30 18 30 Z"
              fill="#d13b40"
              stroke={OUTLINE}
              strokeWidth="1.35"
              strokeLinejoin="round"
            />
            {/* Inner iron cross brace */}
            <path d="M18 17 V27 M13.5 21 H22.5" stroke="#ffe485" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="18" cy="21" r="1.8" fill="#fff6cc" stroke={OUTLINE} strokeWidth="0.8" />
          </>
        );

      case 'counter':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#3c3422" />
                <stop offset="100%" stopColor="#121118" />
              </radialGradient>
              <linearGradient id={id('silver')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="55%" stopColor="#b8c4d1" />
                <stop offset="100%" stopColor="#5e6975" />
              </linearGradient>
              <linearGradient id={id('gblade')} x1="100%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#fff0a6" />
                <stop offset="55%" stopColor="#f0b63e" />
                <stop offset="100%" stopColor="#996418" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#e8be5a" />
            {/* Silver blade (bottom-left to top-right) */}
            <path d="M27 7 L25 11 L13 23 L10 21 L22 9 Z" fill={`url(#${id('silver')})`} stroke={OUTLINE} strokeWidth="1.2" strokeLinejoin="round" />
            <path d="M9 19 L15 25" stroke="#b5832c" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M11 23 L7 27" stroke={OUTLINE} strokeWidth="2.8" strokeLinecap="round" />
            <path d="M11 23 L7 27" stroke="#7d4a2d" strokeWidth="1.4" strokeLinecap="round" />
            {/* Gold riposte blade (top-left to bottom-right) */}
            <path d="M9 7 L14 9 L26 21 L23 23 L11 11 Z" fill={`url(#${id('gblade')})`} stroke={OUTLINE} strokeWidth="1.2" strokeLinejoin="round" />
            <path d="M21 25 L27 19" stroke="#d4d9e0" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M25 23 L29 27" stroke={OUTLINE} strokeWidth="2.8" strokeLinecap="round" />
            <path d="M25 23 L29 27" stroke="#5a3d2b" strokeWidth="1.4" strokeLinecap="round" />
            {/* Crossing spark star */}
            <path
              d="M18 11 L19.5 15 L23.5 16.5 L19.5 18 L18 22 L16.5 18 L12.5 16.5 L16.5 15 Z"
              fill="#fff7bf"
              stroke={OUTLINE}
              strokeWidth="0.9"
              strokeLinejoin="round"
            />
          </>
        );

      case 'block':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="45%" r="60%">
                <stop offset="0%" stopColor="#2c3340" />
                <stop offset="100%" stopColor="#111117" />
              </radialGradient>
              <linearGradient id={id('face')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#b0bcc9" />
                <stop offset="50%" stopColor="#657080" />
                <stop offset="100%" stopColor="#323842" />
              </linearGradient>
              <linearGradient id={id('rim')} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#e8f5ff" />
                <stop offset="100%" stopColor="#6e93b5" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#9cc2e3" />
            {/* Heater shield outer */}
            <path
              d="M8 7 H28 V17 C28 24 22.5 28.5 18 30.5 C13.5 28.5 8 24 8 17 Z"
              fill={`url(#${id('rim')})`}
              stroke={OUTLINE}
              strokeWidth="1.45"
              strokeLinejoin="round"
            />
            {/* Inner recessed iron */}
            <path
              d="M10.5 9.5 H25.5 V16.8 C25.5 22.2 21.4 25.8 18 27.6 C14.6 25.8 10.5 22.2 10.5 16.8 Z"
              fill={`url(#${id('face')})`}
              stroke={OUTLINE}
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
            {/* Center boss ridge */}
            <path d="M18 9.5 V27.6" stroke="#d9e8f5" strokeWidth="1.3" opacity="0.7" />
            <circle cx="18" cy="17.5" r="3" fill="#e6f2fc" stroke={OUTLINE} strokeWidth="1.1" />
            <circle cx="18" cy="17.5" r="1.2" fill="#4f6f8a" />
            {/* Corner rivets */}
            <circle cx="12.5" cy="11.5" r="0.9" fill="#d9e8f5" />
            <circle cx="23.5" cy="11.5" r="0.9" fill="#d9e8f5" />
          </>
        );

      case 'field_of_vision':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#1e3d42" />
                <stop offset="100%" stopColor="#101218" />
              </radialGradient>
              <radialGradient id={id('iris')} cx="45%" cy="45%" r="55%">
                <stop offset="0%" stopColor="#fff099" />
                <stop offset="45%" stopColor="#48d4cc" />
                <stop offset="100%" stopColor="#185d70" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#5adbd1" />
            {/* Radiating sight rays */}
            <path d="M18 4 V8 M18 28 V32 M5 18 H8 M28 18 H31 M8 8 L11 11 M28 8 L25 11 M8 28 L11 25 M28 28 L25 25" stroke="#f0c351" strokeWidth="1.3" strokeLinecap="round" opacity="0.85" />
            {/* Eye sclera */}
            <path
              d="M5 18 C8.5 11.5 13 9.5 18 9.5 C23 9.5 27.5 11.5 31 18 C27.5 24.5 23 26.5 18 26.5 C13 26.5 8.5 24.5 5 18 Z"
              fill="#ece6d5"
              stroke={OUTLINE}
              strokeWidth="1.45"
              strokeLinejoin="round"
            />
            {/* Amber-cyan iris */}
            <circle cx="18" cy="18" r="5.6" fill={`url(#${id('iris')})`} stroke={OUTLINE} strokeWidth="1.2" />
            {/* Pupil */}
            <circle cx="18" cy="18" r="2.4" fill="#10141c" />
            <circle cx="16.2" cy="16.2" r="1.2" fill="#ffffff" />
          </>
        );

      case 'pain_reduction':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#3b202b" />
                <stop offset="100%" stopColor="#121018" />
              </radialGradient>
              <linearGradient id={id('shard')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ff7380" />
                <stop offset="55%" stopColor="#c42b3c" />
                <stop offset="100%" stopColor="#5e1522" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#b5c2d1" />
            {/* Silver rune containment circle */}
            <circle cx="18" cy="18" r="11.5" fill="none" stroke="#c8d4e3" strokeWidth="1.8" />
            <circle cx="18" cy="18" r="9.2" fill="none" stroke="#6f7c8f" strokeWidth="0.9" strokeDasharray="2 2" />
            {/* Dulled crimson shard inside */}
            <path
              d="M18 7.5 L23 16 L19.5 27.5 L16.5 27.5 L13 17 Z"
              fill={`url(#${id('shard')})`}
              stroke={OUTLINE}
              strokeWidth="1.35"
              strokeLinejoin="round"
            />
            <path d="M18 9 L20.5 16.5 L18 25" stroke="rgba(255,220,225,0.45)" strokeWidth="1" fill="none" />
            {/* Silver horizontal sealing bar */}
            <path d="M6.5 18 H29.5" stroke="#d9e4f0" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
            <circle cx="18" cy="6.5" r="1.4" fill="#d9e4f0" stroke={OUTLINE} strokeWidth="0.7" />
            <circle cx="18" cy="29.5" r="1.4" fill="#d9e4f0" stroke={OUTLINE} strokeWidth="0.7" />
          </>
        );

      case 'iyrak_weapons_technique':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#594013" />
                <stop offset="65%" stopColor="#261c0f" />
                <stop offset="100%" stopColor="#120f16" />
              </radialGradient>
              <linearGradient id={id('gold')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#fff8cc" />
                <stop offset="45%" stopColor="#ffd147" />
                <stop offset="100%" stopColor="#b06f14" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#ffda5e" />
            {/* Outer sacred ring */}
            <circle cx="18" cy="18" r="11.5" fill="none" stroke={`url(#${id('gold')})`} strokeWidth="2.1" />
            {/* 8-point radiant star */}
            <path
              d="M18 3 L20.5 13 L31 18 L20.5 23 L18 33 L15.5 23 L5 18 L15.5 13 Z"
              fill={`url(#${id('gold')})`}
              stroke={OUTLINE}
              strokeWidth="1.15"
              strokeLinejoin="round"
            />
            {/* Crossed sword */}
            <path d="M10 26 L25 11 L26.5 9.5 L24 10 L9 25 Z" fill="#f5f8fc" stroke={OUTLINE} strokeWidth="1" strokeLinejoin="round" />
            <path d="M10 22 L14 26" stroke="#c98e2c" strokeWidth="1.9" strokeLinecap="round" />
            {/* Center signet ring */}
            <circle cx="23" cy="23" r="4.2" fill="none" stroke={OUTLINE} strokeWidth="2.8" />
            <circle cx="23" cy="23" r="4.2" fill="none" stroke="#ffe78a" strokeWidth="1.5" />
            <circle cx="18" cy="18" r="2" fill="#fffef0" />
          </>
        );

      case 'swordsmanship':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#2c3342" />
                <stop offset="100%" stopColor="#121118" />
              </radialGradient>
              <linearGradient id={id('blade')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f5f8fc" />
                <stop offset="50%" stopColor="#9aa7b8" />
                <stop offset="100%" stopColor="#586373" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#a7b8cc" />
            {/* Broadsword blade */}
            <path
              d="M28 8 L24 8 L11 21 L15 25 L28 12 Z"
              fill={`url(#${id('blade')})`}
              stroke={OUTLINE}
              strokeWidth="1.35"
              strokeLinejoin="round"
            />
            {/* Fuller line */}
            <path d="M25.5 10.5 L14.5 21.5" stroke="#47505e" strokeWidth="1" strokeLinecap="round" />
            <path d="M24 9.5 L13 20.5" stroke="#ffffff" strokeWidth="0.9" strokeLinecap="round" opacity="0.7" />
            {/* Brass crossguard */}
            <path d="M9 18.5 L17.5 27" stroke={OUTLINE} strokeWidth="4.2" strokeLinecap="round" />
            <path d="M9 18.5 L17.5 27" stroke="#d9a13b" strokeWidth="2.3" strokeLinecap="round" />
            {/* Grip & pommel */}
            <path d="M12.5 23.5 L7.5 28.5" stroke={OUTLINE} strokeWidth="3.8" strokeLinecap="round" />
            <path d="M12.5 23.5 L7.5 28.5" stroke="#6e3f28" strokeWidth="2" strokeLinecap="round" />
            <circle cx="7" cy="29" r="2.1" fill="#d9a13b" stroke={OUTLINE} strokeWidth="1.1" />
          </>
        );

      case 'shieldmanship':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="45%" r="60%">
                <stop offset="0%" stopColor="#3b3124" />
                <stop offset="100%" stopColor="#121118" />
              </radialGradient>
              <linearGradient id={id('iron')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#94a0b0" />
                <stop offset="55%" stopColor="#525b69" />
                <stop offset="100%" stopColor="#282d36" />
              </linearGradient>
              <linearGradient id={id('brass')} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#ffe18a" />
                <stop offset="100%" stopColor="#a6721f" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#d6a345" />
            {/* Tall tower shield */}
            <path
              d="M9 5.5 H27 V24.5 L21 30.5 H15 L9 24.5 Z"
              fill={`url(#${id('iron')})`}
              stroke={OUTLINE}
              strokeWidth="1.45"
              strokeLinejoin="round"
            />
            <path
              d="M11 7.5 H25 V23.5 L20.2 28.5 H15.8 L11 23.5 Z"
              fill="none"
              stroke={`url(#${id('brass')})`}
              strokeWidth="1.35"
              strokeLinejoin="round"
            />
            {/* Brass cross */}
            <path d="M18 7.5 V28.5 M11 16.5 H25" stroke={OUTLINE} strokeWidth="4.4" />
            <path d="M18 7.5 V28.5 M11 16.5 H25" stroke={`url(#${id('brass')})`} strokeWidth="2.6" />
            <circle cx="18" cy="16.5" r="2.2" fill="#fff0b5" stroke={OUTLINE} strokeWidth="0.9" />
          </>
        );

      case 'archery':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#243a2b" />
                <stop offset="100%" stopColor="#111316" />
              </radialGradient>
              <linearGradient id={id('wood')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#d99a5b" />
                <stop offset="100%" stopColor="#6e401d" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#91c77a" />
            {/* Bowstring */}
            <path d="M11 7 L19.5 18 L11 29" fill="none" stroke="#e0d6c3" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" />
            {/* Curved wooden bow */}
            <path
              d="M11 7 C23 8 27 13 27 18 C27 23 23 28 11 29"
              fill="none"
              stroke={OUTLINE}
              strokeWidth="4.2"
              strokeLinecap="round"
            />
            <path
              d="M11 7 C23 8 27 13 27 18 C27 23 23 28 11 29"
              fill="none"
              stroke={`url(#${id('wood')})`}
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            {/* Nocked arrow */}
            <path d="M6 18 H28" stroke={OUTLINE} strokeWidth="3" strokeLinecap="round" />
            <path d="M6 18 H28" stroke="#d9c39c" strokeWidth="1.4" strokeLinecap="round" />
            {/* Arrowhead */}
            <path d="M31 18 L25.5 14.8 L26.8 18 L25.5 21.2 Z" fill="#cfd8e6" stroke={OUTLINE} strokeWidth="1" strokeLinejoin="round" />
            {/* Fletching */}
            <path d="M6 18 L9 15 M6 18 L9 21 M8.5 18 L11 15.5 M8.5 18 L11 20.5" stroke="#8ad472" strokeWidth="1.3" strokeLinecap="round" />
          </>
        );

      case 'discernment':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#2e204a" />
                <stop offset="100%" stopColor="#111018" />
              </radialGradient>
              <radialGradient id={id('lens')} cx="38%" cy="35%" r="65%">
                <stop offset="0%" stopColor="#d9fbff" />
                <stop offset="40%" stopColor="#6cdbe8" />
                <stop offset="80%" stopColor="#7a4fd4" />
                <stop offset="100%" stopColor="#2a1654" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#b38cf5" />
            {/* Brass monocle chain */}
            <path d="M25 23 C28 26 27 30 24 31" fill="none" stroke="#d9a13b" strokeWidth="1.3" strokeDasharray="1.8 1.6" strokeLinecap="round" />
            {/* Crystal lens rim */}
            <circle cx="17.5" cy="17.5" r="9.8" fill="#d9a13b" stroke={OUTLINE} strokeWidth="1.4" />
            <circle cx="17.5" cy="17.5" r="7.8" fill={`url(#${id('lens')})`} stroke={OUTLINE} strokeWidth="1.1" />
            {/* Inner vertical diamond iris */}
            <path d="M17.5 11.5 L21.2 17.5 L17.5 23.5 L13.8 17.5 Z" fill="#1b1236" stroke="#b8f8ff" strokeWidth="0.9" strokeLinejoin="round" />
            <circle cx="17.5" cy="17.5" r="1.4" fill="#e6fcff" />
            {/* Lens specular crescent */}
            <path d="M13 13 C14.5 11.5 17 11.2 19 11.8" stroke="#ffffff" strokeWidth="1.2" fill="none" strokeLinecap="round" opacity="0.85" />
            {/* Handle nub */}
            <circle cx="25.2" cy="23.2" r="1.7" fill="#d9a13b" stroke={OUTLINE} strokeWidth="1" />
          </>
        );

      case 'composure':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="55%" r="60%">
                <stop offset="0%" stopColor="#263140" />
                <stop offset="100%" stopColor="#111218" />
              </radialGradient>
              <linearGradient id={id('flame')} x1="0%" y1="100%" x2="0%" y2="0%">
                <stop offset="0%" stopColor="#4c9bd6" />
                <stop offset="55%" stopColor="#a7f2eb" />
                <stop offset="100%" stopColor="#ffffff" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#93b6cc" />
            {/* Calm slate ring */}
            <circle cx="18" cy="18" r="11.5" fill="none" stroke="#859bb0" strokeWidth="1.7" />
            {/* Balanced lotus petals */}
            <path d="M18 26 C13 26 9 23 8 19 C11.5 19.5 14.5 21 18 26 Z" fill="#63879c" stroke={OUTLINE} strokeWidth="1.15" strokeLinejoin="round" />
            <path d="M18 26 C23 26 27 23 28 19 C24.5 19.5 21.5 21 18 26 Z" fill="#63879c" stroke={OUTLINE} strokeWidth="1.15" strokeLinejoin="round" />
            <path d="M18 26 C13.5 23.5 12 18.5 13 14.5 C15.5 16.5 17 20 18 26 Z" fill="#8bb4c9" stroke={OUTLINE} strokeWidth="1.1" strokeLinejoin="round" />
            <path d="M18 26 C22.5 23.5 24 18.5 23 14.5 C20.5 16.5 19 20 18 26 Z" fill="#8bb4c9" stroke={OUTLINE} strokeWidth="1.1" strokeLinejoin="round" />
            {/* Calm central flame */}
            <path
              d="M18 7.5 C21 12 22.5 15.5 21.5 20 C20.8 22.5 19.5 24 18 24 C16.5 24 15.2 22.5 14.5 20 C13.5 15.5 15 12 18 7.5 Z"
              fill={`url(#${id('flame')})`}
              stroke={OUTLINE}
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <circle cx="18" cy="18.5" r="1.4" fill="#ffffff" />
          </>
        );

      case 'disease_resistance':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="48%" r="60%">
                <stop offset="0%" stopColor="#1b422e" />
                <stop offset="100%" stopColor="#101514" />
              </radialGradient>
              <linearGradient id={id('em')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#8ef5ad" />
                <stop offset="55%" stopColor="#2ca65f" />
                <stop offset="100%" stopColor="#155733" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#58cf85" />
            {/* Emerald shield */}
            <path
              d="M8.5 6.5 H27.5 V17.5 C27.5 24.2 22.2 28.5 18 30.5 C13.8 28.5 8.5 24.2 8.5 17.5 Z"
              fill={`url(#${id('em')})`}
              stroke={OUTLINE}
              strokeWidth="1.45"
              strokeLinejoin="round"
            />
            <path
              d="M11 9 H25 V17 C25 22.2 21 25.8 18 27.4 C15 25.8 11 22.2 11 17 Z"
              fill="#173827"
              stroke="#9ef7bc"
              strokeWidth="0.9"
              strokeOpacity="0.6"
              strokeLinejoin="round"
            />
            {/* Purified drop / coiled serpent motif */}
            <path
              d="M18 11 C20.5 15 22.5 17.5 22.5 20.5 C22.5 23.2 20.5 25 18 25 C15.5 25 13.5 23.2 13.5 20.5 C13.5 17.5 15.5 15 18 11 Z"
              fill="#7cf5a6"
              stroke={OUTLINE}
              strokeWidth="1.15"
              strokeLinejoin="round"
            />
            <path d="M16 19.5 C17.5 18 19.5 19.5 18.5 21.5 C17.5 23 16 22 15.8 21" fill="none" stroke="#16422b" strokeWidth="1.35" strokeLinecap="round" />
            <circle cx="16.5" cy="17.5" r="0.9" fill="#e8fff0" />
          </>
        );

      case 'threshold_of_death':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="46%" r="60%">
                <stop offset="0%" stopColor="#4f1722" />
                <stop offset="100%" stopColor="#120f14" />
              </radialGradient>
              <linearGradient id={id('bone')} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#fff8e8" />
                <stop offset="65%" stopColor="#d4c7b0" />
                <stop offset="100%" stopColor="#8a7c6c" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#e34d5b" />
            {/* Crimson halo */}
            <circle cx="18" cy="15.5" r="10.8" fill="none" stroke="#eb3b49" strokeWidth="2.1" />
            <circle cx="18" cy="15.5" r="12.6" fill="none" stroke="#ff949e" strokeWidth="0.8" strokeDasharray="2 2.5" opacity="0.7" />
            {/* Ivory skull */}
            <path
              d="M11 16 C11 11.2 14.2 8.8 18 8.8 C21.8 8.8 25 11.2 25 16 C25 19 23.5 21 22 22 L21.5 26.8 H14.5 L14 22 C12.5 21 11 19 11 16 Z"
              fill={`url(#${id('bone')})`}
              stroke={OUTLINE}
              strokeWidth="1.35"
              strokeLinejoin="round"
            />
            {/* Crack across crown */}
            <path d="M20.5 9.5 L19 13 L20.5 14.8 L19.2 17" fill="none" stroke="#801a26" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" />
            {/* Eye sockets */}
            <ellipse cx="15" cy="16.5" rx="2.1" ry="2.4" fill="#1a1216" />
            <ellipse cx="21" cy="16.5" rx="2.1" ry="2.4" fill="#1a1216" />
            <circle cx="15" cy="16.5" r="0.8" fill="#ff5463" />
            <circle cx="21" cy="16.5" r="0.8" fill="#ff5463" />
            {/* Nose & jaw lines */}
            <path d="M18 19 L16.8 21.3 H19.2 Z" fill="#1a1216" />
            <path d="M16 24 V26.8 M18 24 V26.8 M20 24 V26.8" stroke={OUTLINE} strokeWidth="1" />
          </>
        );

      case 'sustained_combat':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#3f2c22" />
                <stop offset="100%" stopColor="#121116" />
              </radialGradient>
              <linearGradient id={id('ember')} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#ffd75e" />
                <stop offset="100%" stopColor="#d94e1f" />
              </linearGradient>
              <linearGradient id={id('gauntlet')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#c7ced6" />
                <stop offset="100%" stopColor="#4f5661" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#e08943" />
            {/* Hourglass caps & glass (right side) */}
            <path d="M19.5 7 H30.5 V9 H19.5 Z M19.5 27 H30.5 V29 H19.5 Z" fill="#c9933b" stroke={OUTLINE} strokeWidth="1" />
            <path d="M21 9 H29 L25 18 L29 27 H21 L25 18 Z" fill="rgba(255,215,150,0.18)" stroke="#c9b498" strokeWidth="1.15" strokeLinejoin="round" />
            {/* Ember sand */}
            <path d="M22.5 11 H27.5 L25 16 Z" fill={`url(#${id('ember')})`} />
            <path d="M25 18 L27.8 26.2 H22.2 Z" fill={`url(#${id('ember')})`} />
            <path d="M25 16.5 V22" stroke="#ffd75e" strokeWidth="1.1" />
            {/* Iron gauntlet fist (left side) */}
            <path
              d="M6 15 H16 V22 L14.5 27 H7.5 L6 22 Z"
              fill={`url(#${id('gauntlet')})`}
              stroke={OUTLINE}
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            <path d="M7 11.5 H9.3 V15 H7 Z M9.6 10.5 H12 V15 H9.6 Z M12.3 11 H14.5 V15 H12.3 Z M14.8 12 H16.8 V15 H14.8 Z" fill="#b4bec9" stroke={OUTLINE} strokeWidth="1" strokeLinejoin="round" />
            <path d="M6.5 21.5 H15.5" stroke={OUTLINE} strokeWidth="1.2" />
            <path d="M10.5 17.5 L12.5 17.5" stroke="#ffffff" strokeWidth="1" strokeLinecap="round" opacity="0.7" />
          </>
        );

      case 'enhanced_sensation':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#143a47" />
                <stop offset="100%" stopColor="#0f1218" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#4ee3f0" />
            {/* Concentric sonar waves */}
            <circle cx="18" cy="18" r="12.5" fill="none" stroke="#3bc9d6" strokeWidth="1.3" strokeOpacity="0.45" strokeDasharray="4 2.5" />
            <circle cx="18" cy="18" r="8.8" fill="none" stroke="#68effa" strokeWidth="1.6" strokeOpacity="0.78" />
            <circle cx="18" cy="18" r="5" fill="none" stroke="#bdfcff" strokeWidth="1.4" />
            {/* Stylized ear / sensory crest */}
            <path
              d="M15.5 12 C19.5 10.5 23 13 22.8 17 C22.5 20 20 21.5 19.5 23.5 C19 25.2 17 25.5 15.8 24.2"
              fill="none"
              stroke={OUTLINE}
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <path
              d="M15.5 12 C19.5 10.5 23 13 22.8 17 C22.5 20 20 21.5 19.5 23.5 C19 25.2 17 25.5 15.8 24.2"
              fill="none"
              stroke="#e3fcff"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            {/* Central alert spark */}
            <path d="M16 14.5 L17 17 L19.5 18 L17 19 L16 21.5 L15 19 L12.5 18 L15 17 Z" fill="#fff5b8" stroke={OUTLINE} strokeWidth="0.7" strokeLinejoin="round" />
            <circle cx="7.5" cy="11" r="1.2" fill="#68effa" />
            <circle cx="28.5" cy="25" r="1.2" fill="#68effa" />
          </>
        );

      case 'endurance':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="55%" r="60%">
                <stop offset="0%" stopColor="#4f381a" />
                <stop offset="100%" stopColor="#131117" />
              </radialGradient>
              <linearGradient id={id('bronze')} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#f5c96b" />
                <stop offset="50%" stopColor="#b07a32" />
                <stop offset="100%" stopColor="#5e3b17" />
              </linearGradient>
              <linearGradient id={id('glow')} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#fff7cc" />
                <stop offset="100%" stopColor="#f5b83d" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#f2be52" />
            {/* Golden bastion aura rays */}
            <path d="M18 4 V8 M10 7 L12 10 M26 7 L24 10" stroke="#ffe17d" strokeWidth="1.6" strokeLinecap="round" />
            {/* Fortified bastion wall with crenellations */}
            <path
              d="M6 12 H10.5 V15 H13 V11 H16.2 V14.5 H19.8 V11 H23 V15 H25.5 V12 H30 V29 H6 Z"
              fill={`url(#${id('bronze')})`}
              stroke={OUTLINE}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            {/* Brick joints */}
            <path d="M6 20 H30 M6 24.5 H30 M12 15 V20 M24 15 V20 M10 24.5 V29 M26 24.5 V29" stroke={OUTLINE} strokeWidth="0.95" opacity="0.65" />
            {/* Glowing golden arched gate */}
            <path
              d="M14.5 29 V22.5 C14.5 20.2 16 18.8 18 18.8 C20 18.8 21.5 20.2 21.5 22.5 V29 Z"
              fill={`url(#${id('glow')})`}
              stroke={OUTLINE}
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
            {/* Inner shield rune on gate */}
            <path d="M18 20.8 V26.8 M16 23 H20" stroke="#8a5614" strokeWidth="1.2" strokeLinecap="round" />
          </>
        );

      case 'magic_resistance':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#262a4a" />
                <stop offset="100%" stopColor="#10111a" />
              </radialGradient>
              <linearGradient id={id('ward')} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#b8f7ff" />
                <stop offset="55%" stopColor="#726be8" />
                <stop offset="100%" stopColor="#352a70" />
              </linearGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#958cf5" />
            <path d="M18 5 L29 11 V22 L18 31 L7 22 V11 Z" fill={`url(#${id('ward')})`} stroke={OUTLINE} strokeWidth="1.4" strokeLinejoin="round" />
            <path d="M18 9 L25 13 V20.5 L18 26.5 L11 20.5 V13 Z" fill="#181b30" stroke="#c8f8ff" strokeWidth="1" strokeOpacity="0.8" strokeLinejoin="round" />
            <path d="M18 11.5 L20.5 16.5 L23 18 L20.5 19.5 L18 24 L15.5 19.5 L13 18 L15.5 16.5 Z" fill="#b8f7ff" stroke={OUTLINE} strokeWidth="0.7" />
          </>
        );

      case 'mental_resistance':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#3d224f" />
                <stop offset="100%" stopColor="#110f1a" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#c98ef5" />
            <circle cx="18" cy="18" r="11.5" fill="none" stroke="#c98ef5" strokeWidth="1.8" />
            <path d="M12 22 C11 16 14 10 18 10 C22 10 25 16 24 22 C22.5 25 19.5 26 18 26 C16.5 26 13.5 25 12 22 Z" fill="#5e4b8a" stroke={OUTLINE} strokeWidth="1.3" />
            <path d="M18 10 V26 M13.5 16.5 C16 15.5 20 15.5 22.5 16.5 M14 21 C16.5 20 19.5 20 22 21" stroke="#f0d9ff" strokeWidth="1.15" fill="none" strokeLinecap="round" />
            <circle cx="18" cy="17.5" r="2.2" fill="#fff5b8" stroke={OUTLINE} strokeWidth="0.7" />
          </>
        );

      case 'random_spirit_attack':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#1b3e4d" />
                <stop offset="55%" stopColor="#2e1e4a" />
                <stop offset="100%" stopColor="#100f18" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#7cf0e4" />
            <path d="M10 28 L22 13" stroke="#8a6f4e" strokeWidth="3.2" strokeLinecap="round" />
            <path d="M10 28 L22 13" stroke="#dbc08f" strokeWidth="1.4" strokeLinecap="round" />
            <circle cx="24" cy="11" r="5" fill="#7cf0e4" stroke={OUTLINE} strokeWidth="1.1" opacity="0.92" />
            <circle cx="24" cy="11" r="2.4" fill="#fffef0" />
            <path d="M8 10 L11 12 L9 15 L6 12 Z" fill="#ff8578" stroke={OUTLINE} strokeWidth="0.7" />
            <path d="M29 21 L32 23 L29 26 L26 23 Z" fill="#c98ef5" stroke={OUTLINE} strokeWidth="0.7" />
            <path d="M18 6 L19.8 9 L18 11 L16.2 9 Z" fill="#f5cc53" stroke={OUTLINE} strokeWidth="0.7" />
          </>
        );

      case 'trap_disarm':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#2e2a20" />
                <stop offset="100%" stopColor="#121117" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#e0b050" />
            <circle cx="18" cy="18" r="9.5" fill="none" stroke="#9aa3b0" strokeWidth="2" strokeDasharray="3 2" />
            <path d="M12 24 L24 12" stroke="#f5cc53" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M21 10 L26 15" stroke="#dce2ea" strokeWidth="2" strokeLinecap="round" />
            <circle cx="13" cy="23" r="2.2" fill="#e07b47" stroke={OUTLINE} strokeWidth="0.9" />
          </>
        );

      case 'dungeon_hearing':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#1f2d38" />
                <stop offset="100%" stopColor="#121117" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#7cf0e4" />
            <path d="M14 25 C10 21, 10 14, 15 11 C19 8.5, 22 11.5, 21 15 C20 18, 17 18, 17 21" fill="none" stroke="#d8f7f5" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M24 12 C27 15, 27 21, 24 24" fill="none" stroke="#7cf0e4" strokeWidth="1.6" strokeLinecap="round" />
            <path d="M27.5 9.5 C31.5 14, 31.5 22, 27.5 26.5" fill="none" stroke="#32b5b8" strokeWidth="1.3" strokeLinecap="round" opacity="0.85" />
          </>
        );

      case 'dark_adaptation':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#261f38" />
                <stop offset="100%" stopColor="#0f0e14" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#9b7de0" />
            <path d="M6 18 Q18 9 30 18 Q18 27 6 18 Z" fill="#1e1a2e" stroke="#b594f0" strokeWidth="1.7" />
            <circle cx="18" cy="18" r="4.8" fill="#8f63d6" stroke={OUTLINE} strokeWidth="0.9" />
            <circle cx="18" cy="18" r="2.2" fill="#e6d4ff" />
            <circle cx="16.5" cy="16.5" r="0.9" fill="#ffffff" />
          </>
        );

      case 'unarmed_grit':
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#3a201c" />
                <stop offset="100%" stopColor="#121117" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#e07b47" />
            <path d="M11 22 L11 14 Q11 11 14 11 L22 11 Q25 11 25 15 L25 22 Q25 26 20 26 L15 26 Q11 26 11 22 Z" fill="#d9a57e" stroke={OUTLINE} strokeWidth="1.5" />
            <path d="M14 11 L14 18 M17.5 11 L17.5 18 M21 11 L21 18" stroke="#6b3c28" strokeWidth="1.3" />
            <path d="M10 21 Q18 19 25 22" stroke="#f5cc53" strokeWidth="1.8" fill="none" />
          </>
        );

      default:
        return (
          <>
            <defs>
              <radialGradient id={id('bg')} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor="#262b3b" />
                <stop offset="100%" stopColor="#121117" />
              </radialGradient>
            </defs>
            <PlateBackdrop bgId={id('bg')} accent="#7494b0" />
            <circle cx="18" cy="18" r="10" fill="none" stroke="#8baac4" strokeWidth="1.5" strokeDasharray="3 2" />
            <path
              d="M18 8 L20.8 15.2 L28 18 L20.8 20.8 L18 28 L15.2 20.8 L8 18 L15.2 15.2 Z"
              fill="#c5ddf0"
              stroke={OUTLINE}
              strokeWidth="1.25"
              strokeLinejoin="round"
            />
            <circle cx="18" cy="18" r="2.2" fill="#fff7d6" />
          </>
        );
    }
  };

  return (
    <svg
      viewBox="0 0 36 36"
      width={size}
      height={size}
      aria-hidden="true"
      style={{
        display: 'block',
        flexShrink: 0,
        borderRadius: Math.max(4, Math.round(size * 0.16)),
        opacity: dim ? 0.5 : 1,
        filter: dim
          ? 'grayscale(0.58) brightness(0.82) drop-shadow(0 2px 4px rgba(0, 0, 0, 0.55))'
          : 'contrast(1.06) saturate(1.1) drop-shadow(0 3px 6px rgba(0, 0, 0, 0.65))',
        transition: 'opacity 150ms ease, filter 150ms ease, transform 150ms ease',
      }}
    >
      {renderEmblem()}
    </svg>
  );
}
