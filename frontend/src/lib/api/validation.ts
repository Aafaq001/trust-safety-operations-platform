import { isValidEntityId } from "./identifiers";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

export function isNullableEntityId(value: unknown): value is number | null {
  return value === null || isValidEntityId(value);
}
