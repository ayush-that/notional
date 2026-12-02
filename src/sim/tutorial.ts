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
        title: 'Get your bearings',
        body: 'Click to look around. W A S D walks. Tab shows the whole field from above.',
        patience: 30,
        done: (g) => Math.hypot(g.player.x - this.startX, g.player.z - this.startZ) > 3 || g.player.mode === 'top',
      },
      {
        title: 'Put a tank down',
        body: 'You have a rubber Sherman in your hands. Click the ground to set it down. R turns it.',
        patience: 0,
        tool: 'sherman',
        done: (g) => g.night.placed.some((p) => p.kind === 'decoy'),
      },
      {
        title: 'Watch it go up',
        body: 'Four men are carrying it over and blowing it up. Hold T to let the night run on.',
        patience: 90,
        done: (g) => g.night.placed.some((p) => p.status === 'up'),
      },
      {
        title: 'Cut tracks to it',
        body: 'Nothing drives into a field without leaving marks. Look at the tank and press B. The bulldozer cuts tracks from the road.',
        patience: 60,
        done: (g) => g.night.trails.length > 0 || g.night.dozer.state === 'auto' || g.night.dozer.queue.length > 0,
      },
      {
        title: 'Show that men camp here',
        body: 'Press 2 and set a campfire by the tanks. Then a latrine, a washing line, a fuel dump. A battalion that does not cook is not a battalion.',
        patience: 90,
        tool: 'campfire',
        done: (g) => g.night.placed.filter((p) => EVIDENCE.includes(p.type)).length >= 2,
      },
      {
        title: 'Fill the frame',
        body: 'Nine Shermans make a battalion. Put the rest down inside the dashed frame. Press B with no tank in your sights and the bulldozer goes to all of them.',
        patience: 60,
        tool: 'sherman',
        done: (g) => g.night.placed.filter((p) => p.kind === 'decoy').length >= 9,
      },
      {
        title: 'Wait for the plane',
        body: 'That is the whole trade. Hold Enter when you are done. The camera flies at dawn, and a German with a grease pencil decides what he saw.',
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
    this.game.ui.setLesson({ index: 0, total: 0, title: 'Reading the print', body: 'Each red circle is something that does not look right to him. Every circle costs confidence.', skippable: false, place: 'side' });
  }

  showDebrief() {
    if (!this.active) return;
    this.game.ui.setLesson({ index: 0, total: 0, title: 'Your score', body: 'Confidence times how close his estimate is to the claim. Fifty or better and the next operation opens.', skippable: true, place: 'side' });
    this.game.save.lessonDone = true;
    this.game.persist();
  }
}
