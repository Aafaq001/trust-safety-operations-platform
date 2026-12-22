import { ApiError, ApiNetworkError } from "../../../lib/api/apiError";
import { isValidEntityId } from "../../../lib/api/identifiers";
import { useUser } from "../hooks/useUser";

type ProfileRole = "reporter" | "reported";

interface UserProfileCardProps {
  userId: number;
  role: ProfileRole;
}

const ROLE_CONTENT: Record<
  ProfileRole,
  { title: string; description: string; roleName: string }
> = {
  reporter: {
    title: "Reporter",
    description: "The person who submitted this report.",
    roleName: "reporter",
  },
  reported: {
    title: "Reported user",
    description: "The account named in this report.",
    roleName: "reported user",
  },
};

function getProfileErrorMessage(error: unknown, role: ProfileRole): string {
  const { roleName } = ROLE_CONTENT[role];
  if (error instanceof ApiError && error.status === 404) {
    return `The ${roleName} profile was not found.`;
  }
  if (error instanceof ApiNetworkError) {
    return `Unable to reach the server while loading the ${roleName} profile. Check your connection and try again.`;
  }
  return `The ${roleName} profile could not be loaded. Please try again.`;
}

export function UserProfileCard({ userId, role }: UserProfileCardProps) {
  const { title, description, roleName } = ROLE_CONTENT[role];
  const userQuery = useUser(userId);
  const headingId = `${role}-profile-title`;
  const validId = isValidEntityId(userId);

  return (
    <section
      className={`profile-card profile-card--${role}`}
      aria-labelledby={headingId}
    >
      <h2 id={headingId}>{title}</h2>
      <p className="profile-card__description">{description}</p>

      {!validId ? (
        <p className="profile-card__error" role="alert">
          The {roleName} profile could not be loaded because its user ID is
          invalid.
        </p>
      ) : userQuery.isPending ? (
        <p className="profile-card__state" role="status" aria-live="polite">
          Loading {roleName} profile...
        </p>
      ) : userQuery.isError ? (
        <div className="profile-card__error" role="alert">
          <p>{getProfileErrorMessage(userQuery.error, role)}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              void userQuery.refetch();
            }}
            disabled={userQuery.isFetching}
          >
            {userQuery.isFetching ? "Retrying..." : "Retry profile"}
          </button>
        </div>
      ) : (
        <dl className="detail-grid profile-card__details">
          <div>
            <dt>Username</dt>
            <dd>{userQuery.data.username}</dd>
          </div>
          <div>
            <dt>User ID</dt>
            <dd>{userQuery.data.id}</dd>
          </div>
          <div>
            <dt>Country</dt>
            <dd>{userQuery.data.country}</dd>
          </div>
          <div>
            <dt>Account status</dt>
            <dd>{userQuery.data.account_status}</dd>
          </div>
          <div>
            <dt>Warning count</dt>
            <dd>{userQuery.data.warnings_count}</dd>
          </div>
          <div>
            <dt>Ban count</dt>
            <dd>{userQuery.data.bans_count}</dd>
          </div>
          <div>
            <dt>Banned status</dt>
            <dd>{userQuery.data.is_banned ? "Banned" : "Not banned"}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}
