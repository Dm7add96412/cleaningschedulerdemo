import styles from './Spinner.module.css';

interface Props {
  /** What is being waited for, read out by screen readers. */
  label: string;
  /** Small, for inside a panel's list; large, for a whole page. */
  size?: 'small' | 'large';
}

/** A spinning circle, for waits long enough to notice. */
export function Spinner({ label, size = 'large' }: Props) {
  return <span role="status" aria-label={label} className={`${styles.spinner} ${styles[size]}`} />;
}
