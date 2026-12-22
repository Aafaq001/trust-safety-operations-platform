const timestampFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export const UNAVAILABLE_TIMESTAMP = "Timestamp unavailable";

export function getSafeTimestampMillis(value: string): number {
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

export function formatSafeTimestamp(value: string): string {
  if (value.trim() === "") {
    return UNAVAILABLE_TIMESTAMP;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return UNAVAILABLE_TIMESTAMP;
  }
  try {
    return timestampFormatter.format(date);
  } catch {
    return UNAVAILABLE_TIMESTAMP;
  }
}
