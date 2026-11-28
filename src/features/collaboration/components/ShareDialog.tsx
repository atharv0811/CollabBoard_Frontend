import { useId, useState, type FormEvent } from "react";
import { Trash } from "lucide-react";
import { Avatar } from "@/components/common/Avatar";
import { Input } from "@/components/common/Input";
import { Button } from "@/components/ui/button";
import { Modal } from "@/features/boards/components/BoardDialogs";
import { getApiErrorMessage } from "@/lib/apiError";
import { useBoardMembersMutations, useBoardMembersQuery } from "../hooks/useBoardMembers";
import { useCollabStore } from "../store/collabStore";
import type { EditableRole } from "../types/memberTypes";

interface ShareDialogProps {
  boardId: string;
  onClose: () => void;
}

const selectClass =
  "h-9 rounded-lg border border-input bg-card px-2 text-sm text-foreground outline-none focus-visible:border-brand focus-visible:ring-3 focus-visible:ring-ring/40 disabled:opacity-50";

const ROLE_LABEL = { OWNER: "Owner", EDITOR: "Can edit", VIEWER: "Can view" } as const;

export function ShareDialog({ boardId, onClose }: ShareDialogProps) {
  const members = useBoardMembersQuery(boardId);
  const { add, changeRole, remove } = useBoardMembersMutations(boardId);
  const myRole = useCollabStore((state) => state.role);
  const isOwner = myRole === "OWNER";
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<EditableRole>("EDITOR");
  const [error, setError] = useState<string | null>(null);
  const emailId = useId();
  const errorId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (add.isPending || !email.trim()) return;
    setError(null);
    add.mutate(
      { email: email.trim(), role },
      {
        onSuccess: () => setEmail(""),
        onError: (failure) => setError(getApiErrorMessage(failure, "Couldn't add that person.")),
      },
    );
  };

  return (
    <Modal
      title="Share board"
      description={isOwner ? "Add people who already have a CollabBoard account." : "People with access to this board."}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        {isOwner && (
          <form onSubmit={submit} className="flex flex-col gap-1.5" noValidate>
            <label htmlFor={emailId} className="text-sm font-medium text-foreground">
              Email address
            </label>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  id={emailId}
                  type="email"
                  value={email}
                  autoComplete="off"
                  placeholder="teammate@example.com"
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? errorId : undefined}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setError(null);
                  }}
                  className="h-9"
                />
              </div>
              <select
                aria-label="Role for new collaborator"
                value={role}
                onChange={(event) => setRole(event.target.value as EditableRole)}
                className={selectClass}
              >
                <option value="EDITOR">Can edit</option>
                <option value="VIEWER">Can view</option>
              </select>
              <Button type="submit" disabled={add.isPending || !email.trim()}>
                {add.isPending ? "Adding…" : "Add"}
              </Button>
            </div>
            {error && (
              <p id={errorId} role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
          </form>
        )}

        <ul aria-label="Collaborators" className="flex max-h-64 flex-col gap-1 overflow-y-auto">
          {members.isPending && <li className="text-sm text-muted-foreground">Loading…</li>}
          {members.isError && <li className="text-sm text-destructive">Couldn't load collaborators.</li>}
          {members.data?.map((member) => (
            <li key={member.userId} className="flex items-center gap-2.5 py-1">
              <Avatar name={member.name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{member.name}</p>
                {member.email && <p className="truncate text-xs text-muted-foreground">{member.email}</p>}
              </div>
              {isOwner && member.role !== "OWNER" ? (
                <>
                  <select
                    aria-label={`Role for ${member.name}`}
                    value={member.role}
                    disabled={changeRole.isPending}
                    onChange={(event) =>
                      changeRole.mutate({ userId: member.userId, role: event.target.value as EditableRole })
                    }
                    className={selectClass}
                  >
                    <option value="EDITOR">Can edit</option>
                    <option value="VIEWER">Can view</option>
                  </select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${member.name}`}
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(member.userId)}
                  >
                    <Trash aria-hidden="true" />
                  </Button>
                </>
              ) : (
                <span className="text-xs text-muted-foreground">{ROLE_LABEL[member.role]}</span>
              )}
            </li>
          ))}
        </ul>

        <div className="flex justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
}
