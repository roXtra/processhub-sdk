# ProcessHub SDK repository guidance

## Workflow ownership

The [owner registry](.agents/roxtra-delivery.json) covers the SDK source, tests, package configuration, and delivery files. For a new delivery, enable the supported Roxtra Delivery and Roxtra Delivery Upstream releases from the Roxtra workspace when available in Codex. Invoke `$roxtra-deliver` with the task or acceptance criteria. The [SDK reviewer](.codex/agents/processhub_sdk_reviewer.toml) follows the shared review procedure. Local records go under the ignored `.cache/processhub-sdk-tasks/` directory. Resume in the matching checkout using the exact plugin version recorded for the task.

ProcessHub is a package consumer. Coordinating SDK and app changes in one delivery from either checkout requires Roxtra Delivery 0.8.0 or a compatible later release. A checkout outside the default sibling location can be supplied explicitly. Open-source contributions can follow the repository's build and test commands directly.

## Consumer compatibility

Treat published runtime exports, type declarations, documented import paths, and request and response behavior as public contracts. Inspect the affected imports and call sites when changing those contracts. In a coordinated change, record the shared behavior and checks with the separately reviewed SDK and consumer changes. Verify against a built package and keep its version, hash, and the tested revisions with the local evidence.

## Verification

Use Node.js 24 and the npm version range in [package.json](package.json), following [Build and Test](.github/workflows/buildandtest.yml). Run `npm run check:format` and `npm test` for SDK source changes. The test script builds JavaScript and declarations, runs the linter, and runs Mocha with coverage. For delivery changes, validate the registry, reviewer definition, links, and ignored record path. Use `npm pack --dry-run --json` when checking the package contents.
