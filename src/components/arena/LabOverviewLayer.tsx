'use client';

import { useEffect, useState } from 'react';
import { scoreOverview, type LabOverview } from '@/lib/arena/labOverview';
import type { DirectorEngineState } from '@/lib/arena/useDirectorEngine';
import type { useLabOverview } from '@/lib/arena/useLabOverview';
import { C } from '@/lib/design/tokens';
import { askToTalk, useGibbsPanelOpen } from '@/lib/gibbs/talkSession';
import { StoryPlayer } from './StoryPlayer';
import { WalkthroughInvite } from './WalkthroughInvite';
import { YourTurnSheet } from './YourTurnSheet';

/** Everything "Start with Gibbs" draws over a lab: the offer, the button to replay it, the sheet. */
export function LabOverviewLayer<TInput extends object, TResult, K extends string>({
  overview: ov,
  ctl,
  director,
  drawerOpen,
  canReplay,
  muted,
  onMutedChange,
}: {
  overview: LabOverview<TInput, TResult, K>;
  ctl: ReturnType<typeof useLabOverview<TInput, TResult, K>>;
  director: DirectorEngineState<TInput, TResult>;
  drawerOpen: boolean;
  /** Lab mode with nothing else playing. */
  canReplay: boolean;
  muted: boolean;
  onMutedChange: (muted: boolean) => void;
}) {
  const { status } = director;
  const gibbsPanelOpen = useGibbsPanelOpen();
  /** They chose to explore: one line, for a few seconds, says where the story went. */
  const [pointAtStory, setPointAtStory] = useState(false);
  useEffect(() => {
    if (!pointAtStory) return;
    const t = window.setTimeout(() => setPointAtStory(false), 8000);
    return () => window.clearTimeout(t);
  }, [pointAtStory]);
  const { handleDirectorStatus, outcome, phase } = ctl;
  useEffect(() => handleDirectorStatus(status), [handleDirectorStatus, status]);

  const leave = () => {
    director.stop();
    ctl.end();
  };

  if (phase === 'invite') {
    return (
      <WalkthroughInvite
        kicker={`The ${ov.name} · ${ov.tag}`}
        heading={ov.invite.heading}
        blurb={ov.invite.blurb}
        minutes={2}
        ready={ctl.stageReady}
        drawerOpen={drawerOpen}
        onStart={() => ctl.start(director)}
        onSkip={() => {
          ctl.skipInvite();
          setPointAtStory(true);
        }}
      />
    );
  }
  if (phase === 'story' || phase === 'predict' || phase === 'watching' || phase === 'reveal') {
    const c = ov.challenge;
    const player = ctl.watching && (
      <StoryPlayer
        director={director}
        muted={muted}
        onMutedChange={onMutedChange}
        onAsk={() => {
          director.pause(true);
          askToTalk();
        }}
        onLeave={leave}
      />
    );
    if (phase === 'story') return player;
    return (
      <>
      {player}
      <YourTurnSheet
        phase={phase}
        prompt={c.prompt}
        detail={c.detail}
        predictions={c.predictions}
        runLabel={c.runLabel}
        score={(guesses) => scoreOverview(ov, guesses)}
        costLine={
          outcome
            ? `On a real unit: about $${outcome.totalRepairUsd.toLocaleString('en-US')} in repairs and ${outcome.totalDowntimeHrs} hours down.`
            : null
        }
        restoreLabel={c.restoreLabel}
        restoredHeading={`The ${ov.name} is back`}
        restoredText={c.restoredText}
        doneLabel={`Explore the ${ov.name}`}
        drawerOpen={drawerOpen}
        onRun={() => ctl.run(director)}
        onRestore={ctl.restore}
        onDone={() => {
          director.stop();
          ctl.finish();
        }}
        onSkip={leave}
      />
      </>
    );
  }
  if (phase === 'idle' && canReplay && !gibbsPanelOpen) {
    return (
      <div className="pointer-events-none absolute bottom-24 left-3 z-30 flex flex-col items-start gap-1.5 sm:left-5">
        {pointAtStory && (
          <p role="status" className="glass rounded-2xl px-3 py-1.5 text-[12.5px]" style={{ color: C.textSecondary }}>
            The story waits here, whenever you want it.
          </p>
        )}
        <button
          type="button"
          onClick={() => ctl.start(director)}
          className="glass pointer-events-auto rounded-full px-3 py-1.5 text-[12px] font-bold"
          style={{ color: C.textPrimary }}
        >
          ▶ Start with Gibbs
        </button>
      </div>
    );
  }
  return null;
}
