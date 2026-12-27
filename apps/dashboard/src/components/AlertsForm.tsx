'use client';
import { useActionState } from 'react';
import type { AlertResult, AlertView } from '../lib/alerts.js';
import styles from './PlanEditor.module.css';

export function AlertsForm({ view, canEdit, action }: {
  view: AlertView;
  canEdit: boolean;
  action: (prev: AlertResult | null, form: FormData) => Promise<AlertResult>;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  if (!canEdit) return <p className={styles.note}>Alerts are {view.enabled ? `on (${view.minSeverity} and above)` : 'off'}. Changing them needs the admin role.</p>;
  return (
    <form action={formAction} className={styles.form}>
      <label>Slack incoming webhook {view.hint ? `(saved, ends in …${view.hint}; leave empty to keep it)` : ''}
        <input name="webhook" type="password" autoComplete="off" placeholder="https://hooks.slack.com/services/…" className={styles.editor} />
      </label>
      <label>Send incidents of
        {' '}<select name="min_severity" defaultValue={view.minSeverity}>
          <option value="critical">critical only</option>
          <option value="high">high and critical</option>
          <option value="medium">medium and above</option>
        </select>
      </label>
      <label><input name="enabled" type="checkbox" defaultChecked={view.enabled} /> Alerts on</label>
      <div className={styles.row}>
        <button type="submit" name="intent" value="save" disabled={pending} className={styles.button}>Save</button>
        <button type="submit" name="intent" value="test" disabled={pending || !view.hint} className={styles.button}>Send a test message</button>
        {state?.ok === true ? <span className={styles.ok}>{state.message}</span> : null}
        {state?.ok === false ? <span className={styles.err}>{state.error}</span> : null}
      </div>
    </form>
  );
}
