import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { UserDto } from '@shared/dto';
import { useLogout } from '../api/hooks';
import styles from './UserMenu.module.css';

/** "Tiina Lehtonen" → "TL": the first letters of the first and last names. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return letters.map((w) => w[0]!.toUpperCase()).join('');
}

/** Who is logged in, as a button that opens a menu with the way out. */
export function UserMenu({ me }: { me: UserDto }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const logout = useLogout();
  const navigate = useNavigate();
  const label = me.role === 'manager' ? `${me.name} (manager)` : me.name;

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <div ref={box} className={styles.box}>
      {open && (
        <div role="menu" aria-label="Account" className={styles.menu}>
          <button
            type="button"
            role="menuitem"
            autoFocus
            onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login') })}
          >
            Log out
          </button>
        </div>
      )}
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className={styles.user}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true" className={styles.avatar}>
          {initials(me.name)}
        </span>
        <span className={styles.name}>{label}</span>
      </button>
    </div>
  );
}
