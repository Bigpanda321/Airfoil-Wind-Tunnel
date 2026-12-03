import React from 'react';

export type ActiveSection = 'chamber' | 'polar' | 'guide';

interface TopBarProps {
  activeSection: ActiveSection;
  onNavigate: (section: ActiveSection) => void;
  onResetTunnel: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeSection,
  onNavigate,
  onResetTunnel,
}) => {
  return (
    <header className="w-full bg-white border-b border-slate-200 px-6 py-3.5">
      <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-8">
        <a
          href="#chamber"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('chamber');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          AeroLab Wind Tunnel
        </a>

        <nav
          aria-label="Primary sections"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
        >
          <a
            href="#chamber"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('chamber');
            }}
            className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
              activeSection === 'chamber'
                ? 'text-sky-700 border-sky-600'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Test Chamber
          </a>
          <a
            href="#polar"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('polar');
            }}
            className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
              activeSection === 'polar'
                ? 'text-sky-700 border-sky-600'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Polar &amp; Cp
          </a>
          <a
            href="#guide"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('guide');
            }}
            className={`transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b-2 ${
              activeSection === 'guide'
                ? 'text-sky-700 border-sky-600'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Airfoil Guide
          </a>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onResetTunnel}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
          >
            Reset Tunnel
          </button>
        </div>
      </div>
    </header>
  );
};
