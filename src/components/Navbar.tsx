import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { UserProfile } from '../shared/types';

export type ActivePage = 'home' | 'search' | 'pnr-live' | 'bookings' | 'support' | 'admin';

interface NavbarProps {
  activePage: ActivePage;
  onNavigate: (page: ActivePage) => void;
  user: UserProfile | null;
  onOpenAuth: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ activePage, onNavigate, user, onOpenAuth }) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: Array<{ id: ActivePage; label: string }> = [
    { id: 'home', label: 'Trains' },
    { id: 'pnr-live', label: 'PNR & Live' },
    { id: 'bookings', label: 'My Bookings' },
    { id: 'support', label: 'Support' },
    { id: 'admin', label: 'Admin' },
  ];

  const handleNav = (id: ActivePage) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Clean single-line brand wordmark */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] rounded-md"
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="32" height="32" rx="8" fill="#0B1F3A" />
            <path
              d="M8 21.5L11.5 11C12.1 9.2 13.7 8 15.6 8H22.5C23.3 8 24 8.7 24 9.5V16.5C24 19.3 21.8 21.5 19 21.5H8Z"
              fill="#FFFFFF"
            />
            <path d="M13 12.5H20.5V16H11.8L13 12.5Z" fill="#0B1F3A" />
            <rect x="8" y="23.5" width="16" height="2.2" rx="1.1" fill="#EA580C" />
          </svg>
          <span className="font-display text-xl font-bold tracking-tight text-[#0B1F3A]">
            GoSeat
          </span>
        </button>

        {/* Zone 2: 5 concise single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          {navItems.map((item) => {
            const isActive =
              activePage === item.id || (item.id === 'home' && activePage === 'search');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#0B1F3A] font-semibold'
                    : 'text-slate-600 hover:text-[#0B1F3A]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute left-0 right-0 -bottom-[21px] h-0.5 bg-[#EA580C]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#132B4C] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {user ? user.fullName.split(' ')[0] : 'Sign In'}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            className="md:hidden p-2 text-slate-700 hover:text-[#0B1F3A] rounded-lg"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1">
          {navItems.map((item) => {
            const isActive =
              activePage === item.id || (item.id === 'home' && activePage === 'search');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-slate-100 text-[#0B1F3A] font-semibold'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </header>
  );
};
