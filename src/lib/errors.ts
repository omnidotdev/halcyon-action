/**
 * A failure the action reports as the check's error, with a plain message
 * safe to print in the job log.
 */
class HalcyonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HalcyonError";
  }
}

export default HalcyonError;
