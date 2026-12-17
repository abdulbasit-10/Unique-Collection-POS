export function idleSeconds(value = process.env.POS_IDLE_MINUTES) {
  const minutes = Number(value);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 60 ? minutes * 60 : 300;
}

export function idleDeadline(now = Date.now()) {
  return new Date(now + idleSeconds() * 1000);
}
