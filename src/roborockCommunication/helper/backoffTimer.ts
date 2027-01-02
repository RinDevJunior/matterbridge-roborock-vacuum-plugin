/** One pending retry at a time; the delay doubles on each retry up to a maximum. */
export class BackoffTimer {
	private timer: NodeJS.Timeout | undefined;
	private count = 0;

	constructor(
		private readonly minDelayMs: number,
		private readonly maxDelayMs: number,
	) {}

	public get attempts(): number {
		return this.count;
	}

	public schedule(task: () => void): void {
		if (this.timer) return;

		const delayMs = Math.min(this.minDelayMs * 2 ** this.count, this.maxDelayMs);
		this.count++;
		this.timer = setTimeout(() => {
			this.timer = undefined;
			task();
		}, delayMs);
	}

	public cancel(): void {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = undefined;
		}
	}

	public reset(): void {
		this.cancel();
		this.count = 0;
	}
}
