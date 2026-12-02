// The mission clock: local time in France, August 1944 (Central European summer time, two hours ahead of UTC).
import type { MissionDef } from './missions';

export class MissionClock {
  /** Minutes after local midnight of the mission's first day. */
  minutes: number;

  constructor(public mission: MissionDef) {
    this.minutes = mission.start;
  }

  /** UTC milliseconds of local midnight on the first day. */
  get dayStartMs(): number {
    return Date.UTC(1944, 7, this.mission.day) - 2 * 3600000;
  }

  get ms(): number {
    return this.dayStartMs + this.minutes * 60000;
  }

  get hoursLeft(): number {
    return Math.max(0, (this.mission.dawn - this.minutes) / 60);
  }

  get fraction(): number {
    return (this.minutes - this.mission.start) / (this.mission.dawn - this.mission.start);
  }

  get isDawn(): boolean {
    return this.minutes >= this.mission.dawn;
  }

  /** "02:35" */
  format(): string {
    const m = ((Math.floor(this.minutes) % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }

  static format(minutes: number): string {
    const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }
}
