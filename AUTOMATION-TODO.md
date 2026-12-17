# Reusable automation plan

See the [setup guide, template list and reuse examples](docs/reusable-automations.md) and [runner profile](scripts/automation-runner/profile.example.json). Examples are inactive until configured and run by a workspace member.

## Implemented and checked locally

- [x] Add Google Search Console, Google Analytics 4, Stripe, GetSocialMCP and Deployment. Exercise provider behavior with fixtures.
- [x] Add SEO Analysis and Content Discovery with model-free ranking, source references and duplicate filtering.
- [x] Add Data Tables and Human Approval with workspace records, expiring decisions and checks on managed writes.
- [x] Add Repository, AI Coding Agent, Build & Test and Browser Automation with outbound polling and operator-controlled profiles.
- [x] Extend GitHub, HTML, OpenAI and AI Agent while keeping existing operations.
- [x] Add durable waits, job leases and selective replay for supported linear execution snapshots.
- [x] Add the Automations page for reviews, shared agent profiles, goals, request limits and policy.
- [x] Add nine reusable templates with sample data or explicit setup requirements.
- [x] Check type safety, suites, production build, fresh migrations, workspace isolation, approval and replay, runner handoff, receipt deduplication and browser editing.
- [x] Test a real disposable Git snapshot and Docker test run, plus browser metadata, verification and screenshots.

## Before rollout

- [x] Sync with main at 1f1f3d4 after PR #15. Use the single automation migration 0010 from the reconciled journal.
- [x] Verify upgrades from the billing, retry and earlier automation journals, including preserved records, migration replay and recovery from an interrupted upgrade.
- [ ] Run the full release checks on the combined code, including upgrade, backup and rollback. Never apply the local preview journal directly over the other migration history.
- [ ] Validate OAuth, reporting totals, social previews, model output and deployment identity with authorized test accounts. Confirm provider-specific limits and credentials before turning on schedules.
- [ ] Review each runner profile, allowed files, image, model endpoint, browser steps, authorized reviewers and request limits. Run the exact project tests before connecting a write operation.
- [ ] Verify approved writes against sandbox destinations and reconcile provider receipts. Keep public posts, merges and deployments off until authorized.

## Further coverage

- [ ] Add change-request routing, team notifications and reminders. Current change requests stop the run.
- [ ] Extend selective replay to branched and multi-item snapshots with an explicit side-effect policy.
- [ ] Add spend accounting and per-tool permissions beyond current request counters and profile controls.
- [ ] Validate an end-to-end scheduled campaign and each site's repository, deployment and measurement loop before enabling unattended operation.
