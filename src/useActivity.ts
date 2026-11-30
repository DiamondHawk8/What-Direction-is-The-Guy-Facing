import { useEffect, useState } from 'react';
import type { Snapshot } from './core/viewer.ts';
import { beginActivitySession, emptyActivity, observeActivity, setActivityCollection } from './core/activity.ts';
import type { FeedKind } from './sources/types.ts';

export function useActivity(view: Snapshot, scope: number, kind: FeedKind) {
  const [session, setSession] = useState(() => beginActivitySession(scope, kind));
  const current = session.scope === scope ? session : beginActivitySession(scope, kind);

  useEffect(() => {
    setSession(previous => {
      const selected = previous.scope === scope ? previous : beginActivitySession(scope, kind);
      return observeActivity(selected, { state: view.state, sample: view.sample });
    });
  }, [kind, scope, view.sample, view.state]);

  function toggleCollection() {
    //   simulator always collects
    if (kind !== 'mqtt') return;
    setSession(previous => {
      const selected = previous.scope === scope ? previous : beginActivitySession(scope, kind);
      return setActivityCollection(selected, !selected.collecting);
    });
  }

  return {
    activity: current.activity,
    collecting: current.collecting,
    toggleCollection,
    resetActivity: () => setSession({ ...current, activity: emptyActivity() }),
  };
}
