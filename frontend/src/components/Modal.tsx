import { useEffect, type ReactNode } from 'react';
import styles from './Modal.module.css';

interface Props {
  title: string;
  /** Wide enough for a list of rows with a choice in each. */
  wide?: boolean;
  onClose(): void;
  children: ReactNode;
}

export function Modal({ title, wide = false, onClose, children }: Props) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <div
      className={styles.backdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={title} className={wide ? `${styles.modal} ${styles.wide}` : styles.modal}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}
