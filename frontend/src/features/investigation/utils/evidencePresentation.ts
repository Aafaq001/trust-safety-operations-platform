import { EVIDENCE_TYPES } from "../types/investigation";
import type { EvidenceType } from "../types/investigation";

export const EVIDENCE_TYPE_LABELS: Record<EvidenceType, string> = {
  url: "URL",
  text_reference: "Text reference",
  external_reference: "External reference",
};

export const EVIDENCE_TYPE_OPTIONS = EVIDENCE_TYPES.map((value) => ({
  value,
  label: EVIDENCE_TYPE_LABELS[value],
}));
