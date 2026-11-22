import { useEffect, useId, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function ResponsiveNavigation({
  items,
  trailing,
  ariaLabel = 'Primary navigation',
}) {
  const [isOpen, setIsOpen] = useState(false);
  const menuId = useId();
  const toggleRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        toggleRef.current?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  return (
    <>
      <button
        ref={toggleRef}
        type="button"
        aria-label={isOpen ? 'Close navigation menu' : 'Open navigation menu'}
        aria-expanded={isOpen}
        aria-controls={menuId}
        onClick={() => setIsOpen((open) => !open)}
        className="inline-flex items-center justify-center p-2 rounded-lg text-primary hover:bg-background focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 md:hidden"
      >
        {isOpen ? (
          <X className="w-5 h-5" aria-hidden="true" />
        ) : (
          <Menu className="w-5 h-5" aria-hidden="true" />
        )}
      </button>
      <nav
        id={menuId}
        aria-label={ariaLabel}
        onClick={(event) => {
          if (event.target.closest('a, button')) {
            setIsOpen(false);
          }
        }}
        className={`${isOpen ? 'flex' : 'hidden'} absolute top-full left-0 right-0 z-20 flex-col gap-2 border-t border-border bg-surface p-4 shadow-lg md:static md:z-auto md:flex md:flex-row md:items-center md:gap-1.5 lg:gap-2 xl:gap-3 md:border-0 md:bg-transparent md:p-0 md:shadow-none`}
      >
        {items.map(({ to, label, active = false, testId }) => (
          <Link
            key={to}
            to={to}
            data-testid={testId}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex w-full items-center rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-accent focus:ring-offset-2 md:w-auto md:px-2 md:py-1 lg:px-2.5 lg:py-1.5 xl:px-3 md:text-xs whitespace-nowrap ${
              active
                ? 'border-accent text-accent bg-softGreen'
                : 'border-border text-primary bg-white hover:bg-background'
            }`}
          >
            {label}
          </Link>
        ))}
        {trailing}
      </nav>
    </>
  );
}
