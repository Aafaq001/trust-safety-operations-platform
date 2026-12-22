import { useEffect } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { PageHeader } from "../components/layout/PageHeader";
import { ModerationHistoryPanel } from "../features/moderation-history/components/ModerationHistoryPanel";
import { ModerationUserSelector } from "../features/moderation-history/components/ModerationUserSelector";
import { parseEntityId } from "../lib/api/identifiers";

interface ModerationHistoryLocationState {
  invalidUserId?: boolean;
}

export function ModerationHistoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const rawUserId = searchParams.get("user_id");
  const hasRepeatedUserIdParam = searchParams.getAll("user_id").length > 1;
  const selectedUserId = hasRepeatedUserIdParam
    ? null
    : parseEntityId(rawUserId ?? undefined);
  const hasInvalidUserIdParam =
    (rawUserId !== null || hasRepeatedUserIdParam) && selectedUserId === null;
  const locationState = location.state as ModerationHistoryLocationState | null;
  const showInvalidUserIdNotice =
    selectedUserId === null &&
    (hasInvalidUserIdParam || locationState?.invalidUserId === true);

  useEffect(() => {
    if (hasInvalidUserIdParam) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("user_id");
      setSearchParams(nextParams, {
        replace: true,
        state: { invalidUserId: true } satisfies ModerationHistoryLocationState,
      });
    }
  }, [hasInvalidUserIdParam, searchParams, setSearchParams]);

  function handleSelect(userId: number | null): void {
    const nextParams = new URLSearchParams(searchParams);
    if (userId === null) {
      nextParams.delete("user_id");
    } else {
      nextParams.set("user_id", String(userId));
    }
    setSearchParams(nextParams, { state: null });
  }

  return (
    <>
      <PageHeader
        title="Moderation History"
        description="Review recorded moderation actions for a selected user."
      />
      <div className="workspace-layout">
        <ModerationUserSelector
          selectedUserId={selectedUserId}
          onSelect={handleSelect}
        />

        {selectedUserId === null ? (
          showInvalidUserIdNotice ? (
            <section
              className="report-state report-state--error"
              role="alert"
              aria-labelledby="invalid-user-id-title"
            >
              <h2 id="invalid-user-id-title">Invalid user ID</h2>
              <p>
                The user ID in the address is not valid. Select a user to view
                moderation history.
              </p>
            </section>
          ) : (
            <section className="empty-state" aria-label="No user selected">
              <h2>No user selected</h2>
              <p>
                Select a user above to review their recorded moderation
                actions.
              </p>
            </section>
          )
        ) : (
          <ModerationHistoryPanel userId={selectedUserId} />
        )}
      </div>
    </>
  );
}
