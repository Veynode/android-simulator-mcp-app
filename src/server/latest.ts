/** Does one thing after the other. Of those that come meanwhile only the last still counts. */
export class Latest<Value> {
  readonly #work: (value: Value, isWanted: () => boolean) => Promise<void>;
  #wanted: { value: Value } | undefined;
  #running: Promise<void> | undefined;

  /** `isWanted`: nothing newer has come since. */
  constructor(work: (value: Value, isWanted: () => boolean) => Promise<void>) {
    this.#work = work;
  }

  /** Who began it hears how it ends, and none of those that come meanwhile. */
  do(value: Value): Promise<void> | void {
    this.#wanted = { value };
    if (!this.#running) return (this.#running = this.#run());
  }

  /** None is wanted any more. Answers once the one that is being done has ended. */
  async stop(): Promise<void> {
    this.#wanted = undefined;
    await this.#running?.catch(() => {});
  }

  async #run(): Promise<void> {
    try {
      while (this.#wanted) {
        const one = this.#wanted;
        const isWanted = () => this.#wanted === one;
        try {
          await this.#work(one.value, isWanted);
        } catch (error) {
          if (isWanted()) throw error;
        }
        if (isWanted()) this.#wanted = undefined;
      }
    } finally {
      this.#wanted = undefined;
      this.#running = undefined;
    }
  }
}
