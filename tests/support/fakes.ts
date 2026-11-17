import type { Calendar, Clock, Mail, Push } from "../../src/server/ports.ts";

export class FakeClock implements Clock {
  constructor(private instant = "2026-11-18T00:00:00.000Z") {}
  now() {
    return new Date(this.instant);
  }
  set(instant: string) {
    this.instant = instant;
  }
}

// Fixture mappings do not pretend to implement DST semantics; M07 supplies the real adapter.
export class FakeCalendar implements Calendar {
  readonly dates = new Map<string, string>();
  readonly instants = new Map<string, string>();
  localDate(instant: string, zone: string) {
    const result = this.dates.get(`${instant}|${zone}`);
    if (!result) throw new Error("Missing calendar fixture");
    return result;
  }
  resolve(date: string, time: string, zone: string) {
    const result = this.instants.get(`${date}|${time}|${zone}`);
    if (!result) throw new Error("Missing calendar fixture");
    return result;
  }
}
export class FakeMail implements Mail {
  readonly sent: Parameters<Mail["send"]>[0][] = [];
  failure?: Error;
  async send(message: Parameters<Mail["send"]>[0]) {
    if (this.failure) throw this.failure;
    this.sent.push(structuredClone(message));
    return { reference: `fake-mail-${this.sent.length}` };
  }
}
export class FakePush implements Push {
  readonly sent: Parameters<Push["send"]>[0][] = [];
  result: Awaited<ReturnType<Push["send"]>> = {
    state: "accepted",
    reference: "fake-push",
  };
  async send(message: Parameters<Push["send"]>[0]) {
    this.sent.push(structuredClone(message));
    return this.result;
  }
}
