export function formatDuration(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds} sec`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return seconds ? `${minutes} min ${seconds} sec` : `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export const formatNumber = (n: number) => Math.round(n).toLocaleString("en-US");

export function formatPercent(n: number): string {
  if (n > 0 && n < 1) return "<1%";
  if (n > 99 && n < 100) return ">99%";
  return `${Math.round(n)}%`;
}

/** "Sat 12 Dec". */
export function formatShortDay(date: Date | number): string {
  return new Date(date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
}

export function formatDateTime(date: Date | number): string {
  return new Date(date).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export const plural = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`;

const SMALL_NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/** A length of time in words, for sentences: "five minutes", "40 seconds", "1 minute 30 seconds". */
export function spellLength(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (seconds === 0 && minutes >= 1) return `${SMALL_NUMBERS[minutes] ?? minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const secondsPart = `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
  return minutes === 0 ? secondsPart : `${minutes} ${minutes === 1 ? "minute" : "minutes"} ${secondsPart}`;
}
