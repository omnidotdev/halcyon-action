/** Time the action reads and waits on, swappable in tests */
export type Clock = {
  /** Milliseconds since the epoch */
  now: () => number;
  /** Wait for a number of milliseconds */
  sleep: (ms: number) => Promise<void>;
};

/** The real clock */
const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export default systemClock;
