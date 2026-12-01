import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLogin } from '../api/hooks';
import styles from './LoginPage.module.css';

const DEMO_PASSWORD = 'Employee123!';

// Employees only: the manager's password is private and is not part of the app's code.
const DEMO_ACCOUNTS = [
  'Anna Korhonen',
  'Mikko Virtanen',
  'Laura Mäkinen',
  'Juho Nieminen',
  'Sanna Heikkinen',
  'Antti Koskinen',
  'Elina Laine',
  'Ville Järvinen',
].map((name) => ({ name, email: `${name.split(' ')[0]!.toLowerCase()}@cleaning.demo` }));

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const login = useLogin();
  const navigate = useNavigate();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate({ email, password }, { onSuccess: () => navigate('/') });
  };

  return (
    <main className={styles.page}>
      <h1>Cleaning Scheduler</h1>

      <form className={styles.form} onSubmit={submit}>
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {login.error && (
          <p role="alert" className="error">
            {login.error.message}
          </p>
        )}
        <button type="submit" className="primary" disabled={login.isPending}>
          Log in
        </button>
      </form>

      <section className={styles.demo}>
        <h2 id="demo-accounts">Demo accounts</h2>
        <p>Click an employee to fill in the login.</p>
        <ul aria-labelledby="demo-accounts">
          {DEMO_ACCOUNTS.map((account) => (
            <li key={account.email}>
              <button
                type="button"
                onClick={() => {
                  setEmail(account.email);
                  setPassword(DEMO_PASSWORD);
                }}
              >
                <span>{account.name}</span>
                <small>{account.email}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <footer>Demo – fictional data</footer>
    </main>
  );
}
