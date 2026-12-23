export const EVIDENCE_TYPES = [
  "url",
  "text_reference",
  "external_reference",
] as const;

export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export interface InvestigationNoteCreate {
  content: string;
}

export interface ReportEvidenceCreate {
  evidence_type: EvidenceType;
  reference: string;
  description: string;
}

export interface InvestigationNote {
  id: number;
  report_id: number;
  moderator_id: number;
  content: string;
  created_at: string;
}

export interface ReportEvidence {
  id: number;
  report_id: number;
  submitted_by_moderator_id: number;
  evidence_type: EvidenceType;
  reference: string;
  description: string;
  created_at: string;
}

export function isEvidenceType(value: unknown): value is EvidenceType {
  return (
    typeof value === "string" &&
    (EVIDENCE_TYPES as readonly string[]).includes(value)
  );
}
