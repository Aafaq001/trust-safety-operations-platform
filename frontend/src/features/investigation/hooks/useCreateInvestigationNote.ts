import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../../lib/query/queryKeys";
import { investigationApi } from "../api/investigationApi";
import type { InvestigationNoteCreate } from "../types/investigation";

export interface CreateInvestigationNoteVariables {
  reportId: number;
  request: InvestigationNoteCreate;
}

export function useCreateInvestigationNote() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ reportId, request }: CreateInvestigationNoteVariables) =>
      investigationApi.createInvestigationNote(reportId, request),
    onSuccess: (_note, { reportId }) =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.investigation.notes(reportId),
        exact: true,
      }),
  });
}
