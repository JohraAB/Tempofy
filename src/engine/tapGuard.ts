import { Clock } from './clock';

/** How long a button that has just changed its meaning by itself takes no taps. */
export const TAP_GUARD_MS = 700;

/**
 * When a rest starts or ends by itself, a button can turn into another one: the
 * big one from "pause" into "start now" or back. A tap that was meant for the button before is dropped.
 * Not after a tap of the user: that change is no surprise.
 */
export class TapGuard {
    private resting = false;
    /** The user did something about the rest that is going on. */
    private acted = false;
    private until = -Infinity;

    constructor(subscribe: (listener: () => void) => () => void, isOther: () => boolean, private readonly clock: Clock) {
        subscribe(() => {
            const resting = isOther();
            if (resting === this.resting) return;
            this.resting = resting;
            // A rest only ever starts by itself.
            this.until = resting || !this.acted ? clock.now() + TAP_GUARD_MS : -Infinity;
            this.acted = false;
        });
    }

    /** The user presses something that does not change its meaning. */
    act(): void {
        this.acted = true;
    }

    /** The user presses a button that does. False when the press is to be dropped. */
    accept(): boolean {
        if (this.clock.now() < this.until) return false;
        this.act();
        return true;
    }
}
