/** Drawn here so that it takes the text colour around it and looks the same on every system. */
export function WarningSign({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="currentColor"
    >
      <path
        fillRule="evenodd"
        d="M10.3 3.2 1.5 18.4A2 2 0 0 0 3.2 21.4h17.6a2 2 0 0 0 1.7-3L13.700 3.200a2 2 0 0 0-3.400 0ZM10.800 9h2.400v6h-2.400Zm0 7.500h2.400v2.400h-2.400Z"
      />
    </svg>
  );
}
