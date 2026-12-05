import { useId, type CSSProperties } from 'react';

export interface HeroIllustrationProps {
  className?: string;
}

/**
 * Bespoke geometric Civic Shield & 200-Unit Protection Meter illustration.
 * Contains zero hardcoded text and collapses cleanly to 21:1 Sunlight Mode.
 */
export function HeroIllustration({ className = '' }: HeroIllustrationProps) {
  const uid = useId().replace(/:/g, '');
  const gridId = `hg-grid-${uid}`;
  const arcGradId = `hg-arc-grad-${uid}`;
  const shieldGradId = `hg-shield-grad-${uid}`;

  const arcStyle = {
    '--hg-arc-length': '193',
    '--hg-arc-target': '44'
  } as CSSProperties;

  return (
    <svg
      viewBox="0 0 360 280"
      aria-hidden="true"
      focusable="false"
      className={`hg-hero-svg w-full h-auto select-none ${className}`.trim()}
    >
      <defs>
        <pattern id={gridId} width="20" height="20" patternUnits="userSpaceOnUse">
          <path
            d="M 20 0 L 0 0 0 20"
            fill="none"
            stroke="rgba(148, 163, 184, 0.14)"
            strokeWidth="0.75"
            className="hg-hero-svg-muted"
          />
        </pattern>
        <linearGradient id={arcGradId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="55%" stopColor="#06B6D4" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
        <linearGradient id={shieldGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="rgba(79, 70, 229, 0.24)" />
          <stop offset="100%" stopColor="rgba(30, 27, 75, 0.72)" />
        </linearGradient>
      </defs>

      {/* Coordinate Grid Stage */}
      <rect
        x="8"
        y="8"
        width="344"
        height="264"
        rx="18"
        fill="rgba(8, 11, 26, 0.55)"
        stroke="rgba(99, 102, 241, 0.28)"
        strokeWidth="1"
        className="hg-hero-svg-bg"
      />
      <rect x="8" y="8" width="344" height="264" rx="18" fill={`url(#${gridId})`} />

      {/* Verification Reticle Corner Crosshairs */}
      <g
        stroke="rgba(6, 182, 212, 0.55)"
        strokeWidth="1.2"
        fill="none"
        className="hg-hero-svg-stroke"
      >
        <path d="M 24 34 L 24 24 L 34 24" />
        <path d="M 326 24 L 336 24 L 336 34" />
        <path d="M 24 246 L 24 256 L 34 256" />
        <path d="M 326 256 L 336 256 L 336 246" />
      </g>

      {/* Left Flanking Geometric Telemetry Card */}
      <g>
        <rect
          x="22"
          y="78"
          width="74"
          height="112"
          rx="10"
          fill="rgba(17, 24, 54, 0.85)"
          stroke="rgba(99, 102, 241, 0.35)"
          strokeWidth="1"
          className="hg-hero-svg-bg"
        />
        <circle cx="35" cy="94" r="3.5" fill="#06B6D4" className="hg-hero-svg-fill" />
        <rect
          x="44"
          y="91"
          width="38"
          height="6"
          rx="3"
          fill="rgba(148, 163, 184, 0.35)"
          className="hg-hero-svg-fill"
        />
        {/* Telemetry Mini Bars */}
        <rect x="32" y="142" width="8" height="24" rx="2" fill="#4F46E5" className="hg-hero-svg-fill" />
        <rect x="45" y="130" width="8" height="36" rx="2" fill="#6366F1" className="hg-hero-svg-fill" />
        <rect x="58" y="122" width="8" height="44" rx="2" fill="#06B6D4" className="hg-hero-svg-fill" />
        <rect x="71" y="114" width="8" height="52" rx="2" fill="#F59E0B" className="hg-hero-svg-fill" />
        <line
          x1="31"
          y1="174"
          x2="84"
          y2="174"
          stroke="rgba(148, 163, 184, 0.35)"
          strokeWidth="1"
          className="hg-hero-svg-muted"
        />
      </g>

      {/* Right Flanking Geometric Telemetry Card */}
      <g>
        <rect
          x="264"
          y="78"
          width="74"
          height="112"
          rx="10"
          fill="rgba(17, 24, 54, 0.85)"
          stroke="rgba(245, 158, 11, 0.38)"
          strokeWidth="1"
          className="hg-hero-svg-bg"
        />
        <circle cx="277" cy="94" r="3.5" fill="#F59E0B" className="hg-hero-svg-fill" />
        <rect
          x="286"
          y="91"
          width="38"
          height="6"
          rx="3"
          fill="rgba(148, 163, 184, 0.35)"
          className="hg-hero-svg-fill"
        />
        {/* Geometric Verification Waveform / Check Lines */}
        <polyline
          points="275,148 287,138 299,142 311,122 325,116"
          fill="none"
          stroke="#F59E0B"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="hg-hero-svg-stroke"
        />
        <rect
          x="275"
          y="160"
          width="50"
          height="4"
          rx="2"
          fill="rgba(148, 163, 184, 0.32)"
          className="hg-hero-svg-fill"
        />
        <rect
          x="275"
          y="170"
          width="36"
          height="4"
          rx="2"
          fill="rgba(99, 102, 241, 0.48)"
          className="hg-hero-svg-fill"
        />
      </g>

      {/* Double-Hairline Geometric Civic Shield */}
      <g>
        <path
          d="M 180 28 L 246 54 L 246 132 C 246 184 218 224 180 246 C 142 224 114 184 114 132 L 114 54 Z"
          fill={`url(#${shieldGradId})`}
          stroke="rgba(99, 102, 241, 0.72)"
          strokeWidth="1.5"
          className="hg-hero-svg-bg"
        />
        <path
          d="M 180 37 L 238 60 L 238 131 C 238 178 213 214 180 235 C 147 214 122 178 122 131 L 122 60 Z"
          fill="none"
          stroke="rgba(6, 182, 212, 0.42)"
          strokeWidth="1"
          className="hg-hero-svg-stroke"
        />
      </g>

      {/* Calibrated 200-Unit Protection Meter (240° Arc, r=46, center 180,136) */}
      <g>
        {/* Outer Verification Reticle Ring */}
        <circle
          cx="180"
          cy="136"
          r="54"
          fill="none"
          stroke="rgba(148, 163, 184, 0.2)"
          strokeWidth="1"
          strokeDasharray="3 5"
          className="hg-hero-svg-muted"
        />
        {/* Track Arc */}
        <path
          d="M 140.16 159 A 46 46 0 1 1 219.84 159"
          fill="none"
          stroke="rgba(148, 163, 184, 0.22)"
          strokeWidth="7"
          strokeLinecap="round"
          className="hg-hero-svg-muted"
        />
        {/* Animated Cobalt-to-Amber Gradient Arc */}
        <path
          d="M 140.16 159 A 46 46 0 1 1 219.84 159"
          fill="none"
          stroke={`url(#${arcGradId})`}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray="193"
          strokeDashoffset="44"
          style={arcStyle}
          className="hg-arc-draw hg-hero-svg-stroke"
        />
        {/* Reticle Crosshair Lines */}
        <line
          x1="180"
          y1="74"
          x2="180"
          y2="84"
          stroke="rgba(6, 182, 212, 0.7)"
          strokeWidth="1.5"
          className="hg-hero-svg-stroke"
        />
        <line
          x1="180"
          y1="188"
          x2="180"
          y2="198"
          stroke="rgba(6, 182, 212, 0.7)"
          strokeWidth="1.5"
          className="hg-hero-svg-stroke"
        />
        <line
          x1="118"
          y1="136"
          x2="128"
          y2="136"
          stroke="rgba(6, 182, 212, 0.7)"
          strokeWidth="1.5"
          className="hg-hero-svg-stroke"
        />
        <line
          x1="232"
          y1="136"
          x2="242"
          y2="136"
          stroke="rgba(6, 182, 212, 0.7)"
          strokeWidth="1.5"
          className="hg-hero-svg-stroke"
        />

        {/* Center Geometric Verification Emblem */}
        <circle
          cx="180"
          cy="136"
          r="24"
          fill="rgba(15, 23, 42, 0.85)"
          stroke="rgba(99, 102, 241, 0.55)"
          strokeWidth="1.25"
          className="hg-hero-svg-bg"
        />
        <polyline
          points="169,136 177,144 192,128"
          fill="none"
          stroke="#F59E0B"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="hg-hero-svg-stroke"
        />
        {/* Active Telemetry Pulse Node */}
        <circle
          cx="215"
          cy="115"
          r="4.5"
          fill="#F59E0B"
          className="hg-trace-pulse hg-hero-svg-fill"
        />
      </g>

      {/* Bottom Geometric Calibration Rule */}
      <g>
        <line
          x1="130"
          y1="254"
          x2="230"
          y2="254"
          stroke="rgba(99, 102, 241, 0.45)"
          strokeWidth="1.5"
          className="hg-hero-svg-muted"
        />
        <circle cx="180" cy="254" r="3" fill="#06B6D4" className="hg-hero-svg-fill" />
      </g>
    </svg>
  );
}
