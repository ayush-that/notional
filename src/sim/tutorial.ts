// The first night's lesson. A handful of short prompts, each waiting for one small action, so a new player
// learns the whole trade in a minute: put a tank down, watch it go up, cut tracks to it, show that men camp
// beside it, wait for the plane, and read what the interpreter makes of the print. No step can block the
// game: each one moves on when its action is done, after a while, or when the player skips the lesson.
import type { Game } from '../game';

export interface LessonStep {
  title: string;
  body: string;
  /** Game seconds after which the step gives up waiting. 0 = wait for the action. */
  patience: number;
  /** A tool to put in the player's hands when the step begins. */
  tool?: string;
  done: (game: Game) => boolean;
}

const EVIDENCE = ['campfire', 'latrine', 'laundry', 'fuel'];

export class Tutorial {
  active = false;
  private index = 0;
  private elapsed = 0;
  private startX = 0;
  private startZ = 0;
  private hintShown = false;
  private readonly steps: LessonStep[];

  constructor(private game: Game) {
    this.steps = [
      {
        title: 'Look around',
        body: 'Click the screen, then move the mouse. W A S D walks.',
        patience: 30,
        done: (g) => Math.hypot(g.player.x - this.startX, g.player.z - this.startZ) > 3 || g.player.mode === 'top',
      },
      {
        title: 'Put a tank down',
        body: 'Click the grass to put the rubber tank there.',
        patience: 0,
        tool: 'sherman',
        done: (g) => g.night.placed.some((p) => p.kind === 'decoy'),
      },
      {
        title: 'Watch it go up',
        body: 'Your men pump it up. Hold T to make time go faster.',
        patience: 90,
        done: (g) => g.night.placed.some((p) => p.status === 'up'),
      },
      {
        title: 'Make tracks',
        body: 'Look at the tank and press B. The bulldozer drives tracks to it.',
        patience: 60,
        done: (g) => g.night.trails.length > 0 || g.night.dozer.state === 'auto' || g.night.dozer.queue.length > 0,
      },
      {
        title: 'Make it look lived in',
        body: 'Click near the tanks to light a campfire. Then add one more thing (keys 3 to 5).',
        patience: 90,
        tool: 'campfire',
        done: (g) => g.night.placed.filter((p) => EVIDENCE.includes(p.type)).length >= 2,
      },
      {
        title: 'Fill the frame',
        body: 'Put down more tanks inside the dashed line until you have 9. Then press B.',
        patience: 60,
        tool: 'sherman',
        done: (g) => g.night.placed.filter((p) => p.kind === 'decoy').length >= 9,
      },
      {
        title: 'Wait for the plane',
        body: 'All done? Hold Enter. At dawn the plane takes its photo.',
        patience: 0,
        done: () => false,
      },
    ];
  }

  /** Starts the lesson at the first step (or at the given one). */
  start(at = 0) {
    this.active = true;
    this.index = Math.max(0, Math.min(this.steps.length - 1, at));
    this.begin();
  }

  stop(markDone = true) {
    if (!this.active) return;
    this.active = false;
    this.game.ui.setLesson(null);
    if (markDone) {
      this.game.save.lessonDone = true;
      this.game.persist();
    }
  }

  private begin() {
    const g = this.game;
    const step = this.steps[this.index];
    this.elapsed = 0;
    this.hintShown = false;
    this.startX = g.player.x;
    this.startZ = g.player.z;
    if (step.tool) g.setTool(step.tool as any);
    g.ui.setLesson({ index: this.index + 1, total: this.steps.length, title: step.title, body: step.body, skippable: true });
  }

  private advance() {
    if (this.index >= this.steps.length - 1) return;
    this.index++;
    this.begin();
  }

  /** Called every frame of the night. */
  update(dt: number) {
    if (!this.active) return;
    const g = this.game;
    if (g.phase !== 'night') return;
    const step = this.steps[this.index];
    this.elapsed += dt;
    if (step.done(g)) { this.advance(); return; }
    if (step.patience > 0 && this.elapsed > step.patience) { this.advance(); return; }
    // Halfway through a long wait, say the thing that gets it moving.
    if (!this.hintShown && step.patience > 0 && this.elapsed > step.patience * 0.45) {
      this.hintShown = true;
      if (this.index === 2) g.night.say('Hold T to let the night run on.', 'note');
    }
  }

  /** The note shown over the light table. */
  showAnalysis() {
    if (!this.active) return;
    this.game.ui.setLesson({ index: 0, total: 0, title: 'Reading the print', body: 'Each red circle is something he thinks is fake. Fewer circles, better score.', skippable: false, place: 'side' });
  }

  showDebrief() {
    if (!this.active) return;
    this.game.ui.setLesson({ index: 0, total: 0, title: 'Your score', body: 'Score 50 or more and the next mission opens.', skippable: true, place: 'side' });
    this.game.save.lessonDone = true;
    this.game.persist();
  }
}
