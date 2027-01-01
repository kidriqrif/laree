import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { lap, lapText } from '../domain/gamification.ts';
import type { GamificationInput, LapState } from '../domain/gamification.ts';
import type { Activity, PlannedWorkout, Sport } from '../domain/types.ts';
import { WeekBars } from './WeekBars.tsx';

afterEach(cleanup);

// ---------- Fixtures. Week 1 is days 0 to 6, Monday to Sunday. ----------

function pw(id: string, day: number, sport: Sport, plannedLoad: number, plannedDurationS = 3600): PlannedWorkout {
  return {
    id,
    athleteId: 'amir',
    day,
    order: 1,
    sport,
    title: id,
    steps: [{ id: 's', kind: 'steady', durationS: plannedDurationS }],
    plannedDurationS,
    plannedLoad,
    keySession: false,
  };
}

function act(id: string, day: number, sport: Sport, load: number, durationS = 3600): Activity {
  return {
    id,
    athleteId: 'amir',
    day,
    startMinute: 360,
    sport,
    title: id,
    source: 'file',
    summary: { durationS, movingTimeS: durationS },
    load: { load, method: 'duration', confidence: 'medium', intensity: null },
  };
}

function input(today: number, planned: PlannedWorkout[], activities: Activity[] = []): GamificationInput {
  return { athleteId: 'amir', today, planned, activities, checkIns: [], kudos: [], thresholds: [], races: [], phases: [], excuses: [] };
}

function week1(today: number, planned: PlannedWorkout[], activities: Activity[] = []): LapState {
  return lap(input(today, planned, activities), 1);
}

/** L7: Amir on a Wednesday. Swim 60 of 120, bike 120 of 300, run 140 of 200; expected 60, 150, 120. */
const l7 = week1(
  2,
  [pw('s1', 0, 'swim', 60), pw('s2', 3, 'swim', 60), pw('b1', 1, 'bike', 150), pw('b2', 5, 'bike', 150), pw('r1', 2, 'run', 120), pw('r2', 6, 'run', 80)],
  [act('as', 0, 'swim', 60), act('ab', 1, 'bike', 120), act('ar', 2, 'run', 140)],
);

/** L5: swim 150 of 100, run 150 of 300. */
const l5 = week1(4, [pw('s', 0, 'swim', 100), pw('r', 1, 'run', 300)], [act('as', 0, 'swim', 150), act('ar', 1, 'run', 150)]);

const parts = (c: HTMLElement, part: string) => Array.from(c.querySelectorAll<HTMLElement>(`[data-part="${part}"]`));

describe('WeekBars', () => {
  it('fills each bar by done over planned and puts the line where the plan expects today', () => {
    const { container } = render(<WeekBars lap={l7} />);
    expect(parts(container, 'fill').map((e) => parseFloat(e.style.inlineSize))).toEqual([expect.closeTo(70, 5), 40, 50]);
    expect(parts(container, 'due').map((e) => parseFloat(e.style.insetInlineStart))).toEqual([60, 50, 50]);
  });

  it('names the figure in words and lists every sport for a screen reader', () => {
    render(<WeekBars lap={l7} />);
    const text = lapText(l7);
    expect(screen.getByRole('figure', { name: text.short })).toBeTruthy();
    for (const line of text.full) expect(screen.getByText(line)).toBeTruthy();
  });

  it('stops an over-plan bar at the end and says it is more than planned', () => {
    const { container } = render(<WeekBars lap={week1(6, [pw('r', 1, 'run', 300)], [act('a', 1, 'run', 390)])} />);
    expect(parts(container, 'fill')[0]?.style.inlineSize).toBe('100%');
    expect(container.textContent).toContain('130%');
    expect(container.textContent).toContain('That’s more than planned. Coach can see it.');
  });

  it('names a sport that was done but not planned', () => {
    render(<WeekBars lap={week1(6, [pw('r', 1, 'run', 300)], [act('a', 1, 'run', 200), act('b', 2, 'bike', 50)])} />);
    expect(screen.getByText("Bike: not in this week's plan.")).toBeTruthy();
  });

  it('announces a change, never the first render', () => {
    const { rerender } = render(<WeekBars lap={l7} />);
    expect(screen.getByRole('status').textContent).toBe('');
    rerender(<WeekBars lap={l5} />);
    expect(screen.getByRole('status').textContent).toBe(lapText(l5).short);
  });

  it('says so when there is no plan, and shows planned hours for a week to come', () => {
    const { container, rerender } = render(<WeekBars lap={week1(2, [])} />);
    expect(container.textContent).toContain('No plan this week');
    rerender(<WeekBars lap={week1(-3, [pw('r', 1, 'run', 300, 5400)])} />);
    expect(container.textContent).toContain('planned');
    expect(container.textContent).toContain('1:30');
    expect(parts(container, 'due')).toHaveLength(0);
  });

  it('says in words when a past week was full or excused, and not before it is over', () => {
    const { container, rerender } = render(<WeekBars lap={{ ...l7, status: 'past', fullLap: true, excused: true }} />);
    expect(screen.getByText('Full week').closest('[aria-hidden]')).toBeNull();
    expect(screen.getByText('Excused').closest('[aria-hidden]')).toBeNull();
    rerender(<WeekBars lap={{ ...l7, fullLap: true, excused: true }} />);
    expect(container.textContent).not.toContain('Full week');
  });
});
