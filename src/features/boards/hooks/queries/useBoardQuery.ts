import { useQuery } from "@tanstack/react-query";
import { isClientError } from "@/lib/apiError";
import { getBoard } from "../../api/boardsApis";

export const boardQueryKey = (boardId: string) => ["boards", "detail", boardId] as const;

export const useBoardQuery = (boardId: string | undefined) => {
  return useQuery({
    queryKey: boardQueryKey(boardId ?? ""),
    queryFn: () => getBoard(boardId ?? ""),
    enabled: Boolean(boardId),
    retry: (failureCount, error) => !isClientError(error) && failureCount < 1,
  });
};
