import { ApiNetworkError } from "../../../lib/api/apiError";
import { parseEntityId } from "../../../lib/api/identifiers";
import type { User } from "../../users/types/user";
import { useUsers } from "../../users/hooks/useUsers";

interface ModerationUserSelectorProps {
  selectedUserId: number | null;
  onSelect: (userId: number | null) => void;
}

function getUserListErrorMessage(error: unknown): string {
  if (error instanceof ApiNetworkError) {
    return "Unable to reach the server while loading users. Check your connection and try again.";
  }
  return "Users could not be loaded for selection. Please try again.";
}

function formatUserOption(user: User): string {
  return `User ${user.id} — ${user.username} (${user.account_status})`;
}

export function ModerationUserSelector({
  selectedUserId,
  onSelect,
}: ModerationUserSelectorProps) {
  const usersQuery = useUsers();
  const {
    data: users,
    error,
    isError,
    isFetching,
    isPending,
    refetch,
  } = usersQuery;

  const userList = users ?? [];
  const selectedUser =
    selectedUserId === null
      ? undefined
      : userList.find((user) => user.id === selectedUserId);

  let fallbackOptionLabel: string | null = null;
  if (selectedUserId !== null && selectedUser === undefined) {
    if (isPending) {
      fallbackOptionLabel = `User ${selectedUserId} (loading user details...)`;
    } else if (isError) {
      fallbackOptionLabel = `User ${selectedUserId} (user list unavailable)`;
    } else {
      fallbackOptionLabel = `User ${selectedUserId} (not found in user list)`;
    }
  }

  const showSelector =
    selectedUserId !== null || (!isPending && !isError && userList.length > 0);

  return (
    <section
      className="record-section"
      aria-labelledby="moderation-user-selector-title"
    >
      <h2 id="moderation-user-selector-title">User selection</h2>
      <p className="record-section__description">
        Choose a user to review their recorded moderation actions.
      </p>

      {showSelector ? (
        <div className="form-field moderation-user-selector__field">
          <label htmlFor="moderation-user-selector">User</label>
          <select
            id="moderation-user-selector"
            value={selectedUserId !== null ? String(selectedUserId) : ""}
            onChange={(event) => {
              const value = event.target.value;
              onSelect(value === "" ? null : parseEntityId(value));
            }}
          >
            <option value="">Select a user</option>
            {fallbackOptionLabel !== null ? (
              <option value={selectedUserId ?? ""}>{fallbackOptionLabel}</option>
            ) : null}
            {userList.map((user) => (
              <option key={user.id} value={user.id}>
                {formatUserOption(user)}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {isPending ? (
        <p className="record-section__state" role="status">
          Loading users for selection...
        </p>
      ) : isError ? (
        <div className="record-section__error" role="alert">
          <p>{getUserListErrorMessage(error)}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            {isFetching ? "Retrying..." : "Retry user list"}
          </button>
        </div>
      ) : userList.length === 0 ? (
        <p className="record-section__empty">
          No users are available to select.
        </p>
      ) : null}

      {selectedUserId !== null &&
      !isPending &&
      !isError &&
      selectedUser === undefined ? (
        <p className="record-section__state">
          User ID {selectedUserId} was not found in the loaded user list.
          Moderation history is still loaded for that ID.
        </p>
      ) : null}
    </section>
  );
}
