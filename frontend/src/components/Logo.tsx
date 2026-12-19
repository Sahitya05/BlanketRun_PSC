export function Logo({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="#DCEAF1" />
      <path d="M32 10c8 0 14 6 14 14 0 10-14 22-14 22S18 34 18 24c0-8 6-14 14-14z" fill="#18324B" />
      <path d="M22 24h20c0 8-4.5 12-10 16-5.5-4-10-8-10-16z" fill="#FAF8F3" />
      <path d="M24 26h16v6c-2.5 4-5 6-8 8-3-2-5.5-4-8-8v-6z" fill="#D97745" />
      <path
        d="M32 36c-4 3-7 2.2-8.5.2 1.8 4.6 5.4 7.8 8.5 9.8 3.1-2 6.7-5.2 8.5-9.8C39 38.2 36 39 32 36z"
        fill="#557A62"
      />
    </svg>
  );
}
