import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/lib/apiError";
import { addBoardMember, getBoardMembers, removeBoardMember, updateBoardMemberRole } from "../api/membersApis";
import type { EditableRole } from "../types/memberTypes";

export const boardMembersQueryKey = (boardId: string) => ["boards", "members", boardId] as const;

export const useBoardMembersQuery = (boardId: string | null) =>
  useQuery({
    queryKey: boardMembersQueryKey(boardId ?? ""),
    queryFn: () => getBoardMembers(boardId ?? ""),
    enabled: Boolean(boardId),
  });

export const useBoardMembersMutations = (boardId: string) => {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: boardMembersQueryKey(boardId) });
  const onError = (error: unknown) =>
    toast.error(getApiErrorMessage(error, "Couldn't update collaborators."), { id: "members-error" });

  return {
    add: useMutation({
      mutationFn: (input: { email: string; role: EditableRole }) => addBoardMember(boardId, input.email, input.role),
      onSuccess: refresh,
    }),
    changeRole: useMutation({
      mutationFn: (input: { userId: string; role: EditableRole }) =>
        updateBoardMemberRole(boardId, input.userId, input.role),
      onSuccess: refresh,
      onError,
    }),
    remove: useMutation({
      mutationFn: (userId: string) => removeBoardMember(boardId, userId),
      onSuccess: refresh,
      onError,
    }),
  };
};
