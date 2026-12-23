import React from "react";

interface XolenLogoProps {
  className?: string;
}

export const XolenLogo: React.FC<XolenLogoProps> = ({ className = "h-5 w-auto" }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 120 100"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <path d="M16 14 H36 L66 50 L36 86 H16 L46 50 Z" fill="#00D4FF" />
    <path d="M24.5 21 H32.5 L57 50 L32.5 79 H24.5 L49 50 Z" fill="#101820" opacity="0.18" />
    <path d="M104 14 H84 L54 50 L84 86 H104 L74 50 Z" fill="#101820" />
    <path d="M95.5 21 H87.5 L63 50 L87.5 79 H95.5 L71 50 Z" fill="#FFFFFF" />
  </svg>
);
