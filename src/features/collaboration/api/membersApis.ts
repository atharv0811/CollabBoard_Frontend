import { api } from "@/lib/axios";
import type { BoardCollaborator, EditableRole } from "../types/memberTypes";

export const getBoardMembers = async (boardId: string) => {
  const { data } = await api.get<{ members: BoardCollaborator[] }>(`/boards/${boardId}/members`);
  return data.members;
};

export const addBoardMember = async (boardId: string, email: string, role: EditableRole) => {
  const { data } = await api.post<BoardCollaborator>(`/boards/${boardId}/members`, { email, role });
  return data;
};

export const updateBoardMemberRole = async (boardId: string, userId: string, role: EditableRole) => {
  const { data } = await api.patch(`/boards/${boardId}/members/${userId}`, { role });
  return data;
};

export const removeBoardMember = async (boardId: string, userId: string) => {
  const { data } = await api.delete(`/boards/${boardId}/members/${userId}`);
  return data;
};
