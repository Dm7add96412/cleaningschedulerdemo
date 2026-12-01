import { useEffect, useRef, type ReactNode } from 'react';
import styles from './SidePanel.module.css';

interface Props {
  title: string;
  onClose(): void;
  children: ReactNode;
}

/** Whether a mouse press landed on an element's scrollbar rather than on its content. */
function isOnScrollbar(event: MouseEvent): boolean {
  const element = event.target;
  if (!(element instanceof HTMLElement) || element.clientWidth === 0) return false;
  // The page's own element moves as it scrolls, so the window's edges are what count for it.
  const isPage = element === document.documentElement;
  const box = isPage ? { left: 0, top: 0 } : element.getBoundingClientRect();
  const x = event.clientX - box.left - element.clientLeft;
  const y = event.clientY - box.top - element.clientTop;
  const beyondWidth = x >= element.clientWidth && (isPage || element.offsetWidth > element.clientWidth);
  const beyondHeight = y >= element.clientHeight && (isPage || element.offsetHeight > element.clientHeight);
  return beyondWidth || beyondHeight;
}

/** The drawer on the right. It closes on a click anywhere else, or with Escape. */
export function SidePanel({ title, onClose, children }: Props) {
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    // The press, not the click: by the time of a click, whatever was pressed inside the panel may
    // have been redrawn and would look like it was outside. It also runs before the click itself,
    // so pressing another shift closes this panel and then opens that one.
    const closeOutside = (event: MouseEvent) => {
      if (event.button !== 0 || isOnScrollbar(event)) return;
      if (!panel.current?.contains(event.target as Node)) onClose();
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [onClose]);

  return (
    <aside ref={panel} role="dialog" aria-label={title} className={styles.panel}>
      <div className={styles.top}>
        <h2>{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </div>
      {children}
    </aside>
  );
}
