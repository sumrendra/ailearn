"use client";

import { useState } from "react";
import { useSavedWins } from "@/lib/progress";
import { ActiveChallengeCard } from "./LabChrome";
import { useLabMetrics, type LabChallengeStatus, type MetricsStore } from "./store";

interface ByHandSnapshot {
  challenge: (LabChallengeStatus & { checks?: ReadonlyArray<{ label: string; ok: boolean }> }) | null;
  completed: ReadonlyArray<string>;
}

/** The challenge being solved by hand on the full board (`#free&do=<id>`): its goals, hint, restart and what comes next.
 * The board itself calls `useChallengeHash`: this card mounts before the board has its model. */
export function ByHandCard<S extends ByHandSnapshot>({ topic, store, challenges, onStart, onStop }: {
  topic: string;
  store: MetricsStore<S>;
  challenges: ReadonlyArray<{ id: string }>;
  onStart: (id: string) => void;
  onStop: () => void;
}) {
  const { challenge: c, completed } = useLabMetrics(store);
  const [hint, setHint] = useState(false);
  const start = (id: string) => {
    setHint(false);
    onStart(id);
  };
  useSavedWins(topic, completed);
  const at = challenges.findIndex((x) => x.id === c?.id);
  const next = at >= 0 ? challenges[at + 1] : undefined;
  return (
    <ActiveChallengeCard
      challenge={c}
      checks={c?.checks}
      showHint={hint}
      onToggleHint={() => setHint((h) => !h)}
      onRestart={() => c && start(c.id)}
      onClose={onStop}
      onNext={next ? () => window.location.assign(`#c=${next.id}`) : undefined}
    />
  );
}
