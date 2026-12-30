// Single-worker simulator. No network or production credentials.
export class Queue {
  pending = new Map();
  states = new Map();
  used = 0;
  day = '';
  busy = false;
  request(key, reason = 'manual') {
    const priority = { periodic: 1, initial: 2, manual: 3, report: 4 };
    if (!Object.hasOwn(priority, reason)) throw Error('Solicitud desconocida');
    if (reason === 'report') this.states.delete(key);
    if (
      !this.pending.has(key) ||
      priority[this.pending.get(key)] < priority[reason]
    )
      this.pending.set(key, reason);
  }
  visible(key, ms) {
    const ok = this.states.get(key);
    return (
      !!ok &&
      ms >= ok &&
      ms - ok < 43200000 &&
      this.local(ok).day === this.local(ms).day
    );
  }
  local(ms) {
    const d = new Date(ms - 5 * 3600000);
    return {
      day: d.toISOString().slice(0, 10),
      minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
    };
  }
  async next(ms, healthy, check) {
    const { day, minutes } = this.local(ms);
    if (
      this.busy ||
      !healthy ||
      minutes < 450 ||
      minutes >= 1260 ||
      day < this.day
    )
      return false;
    if (day !== this.day) {
      this.day = day;
      this.used = 0;
    }
    for (const key of this.states.keys())
      if (!this.visible(key, ms)) this.request(key, 'periodic');
    if (this.used + 4 > 600 || !this.pending.size) return false;
    const rank = ['report', 'manual', 'initial', 'periodic'];
    const [key, reason] = [...this.pending].sort(
      (a, b) => rank.indexOf(a[1]) - rank.indexOf(b[1]),
    )[0];
    this.pending.delete(key);
    this.busy = true;
    this.used += 4;
    try {
      const verified = await check(key, reason);
      if (verified === true && this.pending.get(key) !== 'report')
        this.states.set(key, ms);
      else this.states.delete(key);
    } catch (e) {
      this.states.delete(key);
      this.request(key, reason);
      throw e;
    } finally {
      this.busy = false;
    }
    return true;
  }
}
