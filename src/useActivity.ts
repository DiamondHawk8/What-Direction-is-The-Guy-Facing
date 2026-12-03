import { useEffect, useState } from 'react';
import type { Snapshot } from './core/viewer.ts';
import { beginActivitySession, emptyActivity, observeActivity, setActivityCollection } from './core/activity.ts';
import type { FeedKind } from './sources/types.ts';

export function useActivity(view: Snapshot | null, scope: number, kind: FeedKind | null, offset: number) {
  const [session, setSession] = useState(() => beginActivitySession(scope, kind));
  const current = session.scope === scope ? session : beginActivitySession(scope, kind);

  useEffect(() => {
    setSession(previous => {
      const sameScope = previous.scope === scope;
      const selected = sameScope ? previous : beginActivitySession(scope, kind);
      const sample = view?.sample;
      // A simulator can keep running when the account changes. Wait for its next sample.
      if (!sameScope && sample && sample.session_id === previous.activity.lastSession &&
          sample.seq === previous.activity.lastSequence) {
        return selected;
      }
      return view ? observeActivity(selected, view, offset) : selected;
    });
  }, [kind, scope, offset, view?.sample, view?.state]);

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
