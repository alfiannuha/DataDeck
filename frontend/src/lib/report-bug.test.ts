import { describe, expect, it } from "vitest";

import { REPOSITORY } from "./app-config";
import { buildNewIssueUrl, issueBody, issueTitle } from "./report-bug";

describe("bug report issue URL", () => {
  it("targets the official repository", () => {
    expect(REPOSITORY.owner).toBe("alfiannuha");
    expect(REPOSITORY.repo).toBe("DataDeck");
    expect(buildNewIssueUrl()).toContain(
      "https://github.com/alfiannuha/DataDeck/issues/new?",
    );
  });

  it("prefills an encoded title and body", () => {
    const url = new URL(buildNewIssueUrl());
    expect(url.searchParams.get("title")).toBe(issueTitle());
    expect(url.searchParams.get("body")).toContain("### Bug Description");
    expect(url.searchParams.get("body")).toContain("### Environment");
  });

  it("never includes credentials, keys or connection strings", () => {
    const body = issueBody().toLowerCase();
    for (const term of ["password", "encryption key", "postgres://", "mysql://", "token="]) {
      expect(body).not.toContain(term);
    }
  });

  it("fills environment fields from the app", () => {
    const body = issueBody();
    expect(body).toContain("DataDeck Version:");
    expect(body).toContain("Operating System:");
    expect(body).toContain("Architecture:");
    expect(body).toContain("Application Channel:");
  });
});
