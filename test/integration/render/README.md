# Render tests

These tests define how a style should **look**, not only how it is described in words.
Each test is a `style.json` and the image a renderer is expected to produce from it.
Map renderers can use these test to check for comformance with the MapLibre Style Specification.

## Layout

```
render/
├── assets/
└── tests/
    ├── static/<group>/<test>/
    ├── runtime/<group>/<test>/
    └── placement/<group>/<test>/
```

A test folder contains `style.json` and `expected.png`. It may also contain platform-specific variants
(`expected-<platform>.png`) when a platform cannot match `expected.png` exactly.

`assets/` holds the tiles, glyphs, sprites, data and styles that tests reference with `local://` URLs,
e.g. `local://tiles/{z}-{x}-{y}.mvt` resolves to `assets/tiles/{z}-{x}-{y}.mvt`.

## Families

- **static** - the image is defined by `style.json` alone, with no operations. This is the preferred kind of test and
  should render identically in all renderers.
- **runtime** - the test runs `operations` before the image is captured. Operations come from a small, closed set and
  should only be used when the behavior cannot be tested statically.
- **placement** - the test depends on label placement and collision (any `symbol` layer). Placement currently differs
  between renderers, so these tests live here until they can move to `static` or `runtime`.

## Test format

Test options live in `metadata.test` of `style.json`:

| Field        | Meaning                                                        |
| ------------ | -------------------------------------------------------------- |
| `width`      | Output width in pixels (default 512)                           |
| `height`     | Output height in pixels (default 512)                          |
| `pixelRatio` | Device pixel ratio (default 1)                                 |
| `allowed`    | Allowed fraction of mismatching pixels                         |
| `operations` | `runtime` only: `[name, ...args]` steps run before the capture |

## Syncing with renderers

Each renderer keeps a copy of `tests/` and `assets/` and runs them with its own harness. Changes travel both ways
through this repository with [`build/sync-render-tests.ts`](../../../build/sync-render-tests.ts):

- A renderer's daily job runs `pull-spec` from a clone of this repository and opens a pull request in the renderer.
- This repository's daily job runs `pull-renderer` for each renderer and opens a pull request here.

A renderer describes its copy in `render-test-sync.json` at the root of its repository:

```json
{
    "commit": "<the style spec commit the copy was last synced with>",
    "tests": "test/integration/render/tests/spec",
    "assets": "test/integration/assets",
    "localFiles": ["test/integration/assets/test-page.html"]
}
```

Only the sync writes `commit`. Comparing both sides with that commit tells a test a renderer added from one this
repository removed: a file changed on one side only is taken from that side, and a file changed on both is left alone
and listed in the pull request. `localFiles` are the renderer's own files inside those folders, never synced.

To start, a renderer writes the file without `commit` and runs `init`, which copies the tests and assets into its
folders and records the commit. A test the renderer cannot pass goes on the renderer's own ignore list, not here.
