# Security Policy

## Supported versions

The current major release (3.x) receives security updates.

## Reporting a vulnerability

Please report suspected vulnerabilities privately to the repository maintainers rather than opening a public issue. Include:

- A description of the issue and its impact.
- Steps to reproduce (or a minimal proof of concept).
- Affected files or endpoints.

Do not include real credentials or private user data in a report. Maintainers will acknowledge receipt, investigate, and coordinate a fix and disclosure timeline.

## Security model

- Server state is a public, shared resource: never store secrets in `server/state-rpc.js` or in any client-served file.
- Author keys are browser-generated random tokens; only salted hashes are sent to the server.
- Uploaded images and published stories are public to visitors of the configured server.
- API keys entered in Settings stay in the browser's localStorage and are sent only to the endpoint you choose.
- The moderation control is restricted to loopback connections when running `server/index.js`; place the server behind an authenticated proxy before exposing it publicly.
