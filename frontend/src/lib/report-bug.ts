import { newIssueUrl } from "@/lib/app-config";
import { BUILD_INFO } from "@/lib/build-info";
import { detectPlatform } from "@/lib/github-release";

/**
 * Build the prefilled GitHub New Issue URL for DataDeck (PRF v0.5.2). The body
 * is a plain template: only non-sensitive application metadata (version, OS,
 * architecture, channel) is filled in — never credentials, keys, tokens, SQL,
 * or connection details.
 */

export function issueTitle(): string {
  return `[Bug] DataDeck Bug Report - v${BUILD_INFO.version}`;
}

export function issueBody(): string {
  const platform = detectPlatform();
  const os = platform.os === "unknown" ? "Unknown" : platform.os;
  const arch = platform.arch === "unknown" ? "Unknown" : platform.arch;
  return `### Bug Description

<!-- Please describe what happened and what you expected to happen. -->

### Steps to Reproduce

1.
2.
3.

### Expected Behavior

<!-- Describe the expected behavior. -->

### Actual Behavior

<!-- Describe what actually happened. -->

### Environment

- DataDeck Version: ${BUILD_INFO.version}
- Operating System: ${os}
- Architecture: ${arch}
- Application Channel: ${BUILD_INFO.channel}

### Additional Information

<!-- Add additional context, screenshots, or error messages if available. -->

### Diagnostic Information

<!-- Optional sanitized diagnostic information. -->
`;
}

export function buildNewIssueUrl(): string {
  return newIssueUrl(issueTitle(), issueBody());
}
