# External nodes

Use **Custom Nodes** at `/custom-nodes` or open the node picker in a workflow. Workspace owners and admins can install packages, switch versions and uninstall. Other members can search the catalog. Changes apply to the current workspace.

## Install an official integration

1. Open **Marketplace**, find the package and click **Install**. A package can provide several nodes.
2. Select a node in the workflow editor and configure its credentials. Installing a package does not create credentials or connect an account.
3. To remove the whole package, use **Installed Nodes** and **Uninstall**. Workflows referencing it will need the package again. Other workspaces retain their installations.

The API and every worker load the same bundled catalog. This release has 34 packages with 59 definitions in development. Production loads 22 approved packages. The allowlist is in [OfficialCatalog.ts](../../backend/src/services/nodes/OfficialCatalog.ts). The other 12 require further provider review or local dependencies. In development the NodeDrop integration uses the workflow's workspace and exposes credential metadata only. Manage keys and permissions in credential settings.

Official installations pin a version and a checksum. Only the version bundled with the running image is available. If a replacement image changes that version, the previous pin will stop executing until an admin selects the new version or the matching image is restored. Coordinate image upgrades for the API and workers. Test the upgrade against a copy of the database first. Older global installations with matching definitions and no package ID remain server-managed.

## Create an isolated transform

In **Create Node**, edit the example, select **Validate Package** and then **Install in workspace**. Validation checks the format and syntax without installing. Run the node with sample input to check its behavior. You can also save a JSON file and use **Upload**.

```json
{
  "format": "nodedrop-transform-v1",
  "name": "community-uppercase",
  "version": "1.0.0",
  "displayName": "Uppercase",
  "description": "Convert each text field to uppercase.",
  "source": "return items.map(row => ({ ...row, text: String(row.text ?? '').toUpperCase() }));"
}
```

The function is synchronous. It receives JSON rows in `items` and returns an array of up to 10,000 objects. QuickJS runs in a disposable child process without host bindings for credentials, network, modules or files. Only send fields intended for that transform. Limits include 32,768 source characters, a 1 MiB request, 1 MiB output, 16 MiB guest heap, 256 KiB stack, a 400 ms guest execution deadline and a four-second process timeout. Each host process allows four concurrent transforms.

Use a unique `community-` name and a numeric three-part version. Installing another version of the same name switches this workspace. The same version cannot be overwritten with different contents. Select a previously uploaded version in **Marketplace** to roll back. Uninstall removes active nodes and keeps version history for reinstallation. Uploaded transforms cannot import a provider SDK. Native JavaScript packages and ZIP archives are for reviewed distribution through the image build only.

## Author an official package

The sibling repository's `registry/<id>/` is the authoring location. The application contains a self-contained snapshot under `backend/official-nodes/`. Running a checkout or building an image does not require the sibling repository. The legacy `backend/custom-nodes/` directory is ignored.

Use the [GitHub package](../../backend/official-nodes/github/package.json) as a manifest example. Declare each relative file exactly once in `nodeDrop.nodes`, `nodeDrop.credentials` or `nodeDrop.oauthProviders`. Match case on disk. Keep properties, operations and transport separate for larger providers. Declare provider dependencies and make them available to the backend image. Use [the TypeScript SDK](../../packages/node-sdk/src/index.ts) for parameter defaults, input and output helpers, and bounded retries. The second argument to `getNodeParameter` is the item index. Use `parameter(this, "options", {})` for a fallback. Pass the real HTTP method when using retries.

Bump the package version whenever a shipped file changes. From the application root with the repositories side by side, run

```sh
bun install --frozen-lockfile
bun run build:shared
node ../custom-nodes/scripts/verify-registry.mjs
bun run nodes:sync
node scripts/sync-official-nodes.mjs --check
bun run test:nodes
bun run typecheck:backend
bun run typecheck:frontend
bun run --cwd frontend test --run CustomNodesPage.test CustomNodeList.test CustomNodeSystem.test
```

Set `NODEDROP_NODE_SOURCE` to an alternative registry path when necessary. Review the generated files and `catalog.lock.json` together. Remove obsolete files from the snapshot deliberately. The loader rejects unknown files, symlinks, missing entries and changed checksums. Restart development services after adding or removing packages. The optional `--local-mirror` sync flag also writes the old ignored folder and is unnecessary for normal builds.

To check the production image, use Docker and Playwright with Chromium installed under `tests/browser`. These checks start disposable services and exercise the real database, workspace boundaries, browser and worker.

```sh
docker build -t nodedrop-nodes:review .
node tests/production-smoke.mjs nodedrop-nodes:review --catalog
node tests/production-smoke.mjs nodedrop-nodes:review --marketplace --ui
```

## Workspace API

Use an authenticated session and the active workspace header `x-workspace-id`. All routes below are relative to `/api/custom-nodes`.

| Method and path | Purpose |
| --- | --- |
| GET `/packages` | List installed packages |
| GET `/marketplace/search?query=github` | Find bundled and uploaded packages |
| GET `/marketplace/packages/:id` | Inspect versions and node types |
| POST `/marketplace/install` or `/marketplace/update` | Select a release using `packageId` and `version` |
| POST `/transforms/validate` | Check a transform JSON object without installing |
| POST `/transforms` | Store and activate a transform JSON object |
| DELETE `/packages/:node` | Uninstall a package using one of its node type names |
