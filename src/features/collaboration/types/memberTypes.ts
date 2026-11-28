import type { BoardRole } from "./collabTypes";

export type EditableRole = Exclude<BoardRole, "OWNER">;

export interface BoardCollaborator {
  userId: string;
  name: string;
  email?: string;
  avatarUrl: string | null;
  role: BoardRole;
}
