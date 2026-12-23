interface Props {
  locked: boolean;
  onClick: (e: React.MouseEvent) => void;
  className?: string;
  /** Dashboard card uses icon + short label; editor can use label only */
  variant?: 'card' | 'toolbar';
}

function LockIcon({ closed }: { closed: boolean }) {
  if (closed) {
    return (
      <svg className="order-lock-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="currentColor"
          d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V11a2 2 0 0 0-2-2zm-3 0h-4V7a2 2 0 0 1 4 0v2z"
        />
      </svg>
    );
  }
  return (
    <svg className="order-lock-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M18 11h-1V7a5 5 0 0 0-9.9-.98L7 8.2V11H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zm-7 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4z"
      />
    </svg>
  );
}

export function OrderLockButton({ locked, onClick, className = '', variant = 'card' }: Props) {
  const label = locked ? 'Unlock' : 'Lock';
  return (
    <button
      type="button"
      className={`btn btn-ghost btn-sm order-lock-btn${locked ? ' order-lock-btn--locked' : ''} ${className}`.trim()}
      onClick={onClick}
      title={
        locked
          ? 'Unlock project — edit units and prices again'
          : 'Lock project — view only after wood is ordered (cut list still works)'
      }
      aria-label={locked ? 'Unlock project for editing' : 'Lock project as view only'}
    >
      <LockIcon closed={locked} />
      {variant === 'card' ? label : locked ? 'Unlock project' : 'Lock project'}
    </button>
  );
}