/**
 * Central repository configuration for DataDeck (single source of truth for the
 * official release/issue endpoints). Nothing here is user input.
 */
export const REPOSITORY = {
  owner: "alfiannuha",
  repo: "DataDeck",
} as const;

export const REPO_BASE_URL = `https://github.com/${REPOSITORY.owner}/${REPOSITORY.repo}`;

export const LATEST_RELEASE_API_URL =
  `https://api.github.com/repos/${REPOSITORY.owner}/${REPOSITORY.repo}/releases/latest`;

export function newIssueUrl(title: string, body: string): string {
  const params = new URLSearchParams();
  params.set("title", title);
  params.set("body", body);
  return `${REPO_BASE_URL}/issues/new?${params.toString()}`;
}

export function releasePageUrl(tagName: string): string {
  return `${REPO_BASE_URL}/releases/tag/${encodeURIComponent(tagName)}`;
}
