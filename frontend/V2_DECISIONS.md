# V2 Frontend Decisions

This frontend is a V2 of `/Users/aleon/Documents/Dev/ai-platform`, using the previous platform as a functional/domain reference rather than a UI template.

## Scope Decisions

- Ignore Metrics for now.
- Ignore Agent Architecture Graph for now.
- Ignore Notifications for now.
- Ignore Daily Report for now.
- Continue implementing the remaining relevant platform capabilities in the V2 frontend with improved UI/UX and mock APIs first.

## Remaining Capabilities To Carry Forward

- Organization secrets / secret references.
- Provider and model catalog selection.
- Data connectors as part of the knowledge base/data workflow.
- RAG search/test workflow with clear frontend contract.
- Conversations or operational conversation browser, if distinct from AI Chat.
- Auth/onboarding/organization/workspace guards when moving closer to a real backend.
- User profile/preferences/security only when needed beyond mock account menu actions.

## Implementation Notes

- Data connectors and RAG testing should remain integrated inside Knowledge Bases for now instead of becoming separate sidebar modules.
- Conversations are represented by AI Chat for the current mock frontend. Revisit only if we need a separate operational inbox/conversation browser.
- Auth, onboarding, organization guards, and workspace guards should be designed once backend/auth direction is clearer.

## Backend Direction

- Backend language is undecided: Go, Rust, or TypeScript.
- Keep frontend contracts backend-neutral.
- Prefer zod schemas, React Query hooks, and isolated mock API modules so HTTP integration can replace mocks later.
