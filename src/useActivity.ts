import { useEffect, useState } from 'react';
import type { Snapshot } from './core/viewer.ts';
import { emptyActivity, recordActivity } from './core/activity.ts';

export function useActivity(view: Snapshot, scope: number) {
  const [record, setRecord] = useState(() => ({ scope, activity: emptyActivity() }));
  useEffect(() => {
    setRecord(previous => {
      const current = previous.scope === scope ? previous.activity : emptyActivity();
      const next = view.state === 'LIVE' && view.sample ? recordActivity(current, view.sample) : current;
      return previous.scope === scope && next === previous.activity ? previous : { scope, activity: next };
    });
  }, [scope, view.sample, view.state]);

  return {
    activity: record.scope === scope ? record.activity : emptyActivity(),
    resetActivity: () => setRecord({ scope, activity: emptyActivity() }),
  };
}
