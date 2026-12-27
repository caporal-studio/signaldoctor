'use client';
import { useActionState } from 'react';
import type { SaveResult } from '../lib/plans.js';
import styles from './PlanEditor.module.css';

export function PlanEditor({
  initial,
  canEdit,
  action,
}: {
  initial: string;
  canEdit: boolean;
  action: (prev: SaveResult | null, form: FormData) => Promise<SaveResult>;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className={styles.form}>
      <textarea name="yaml" defaultValue={initial} readOnly={!canEdit} spellCheck={false} className={styles.editor} rows={28} aria-label="Tracking plan (YAML)" />
      {canEdit ? (
        <div className={styles.row}>
          <button type="submit" disabled={pending} className={styles.button}>{pending ? 'Saving…' : 'Validate and save'}</button>
          {state?.ok === true ? <span className={styles.ok}>Saved. Collector and worker use it within about 15 seconds.</span> : null}
          {state?.ok === false ? <span className={styles.err}>Not saved: {state.error}</span> : null}
        </div>
      ) : (
        <p className={styles.note}>Read only. Editing needs the editor role.</p>
      )}
    </form>
  );
}
