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

A test belongs to the first family that fits it:

1. **placement** - the style has a `symbol` layer, so the image depends on label placement and collision. Placement
   currently differs between renderers, so these tests live here until they can move to `static` or `runtime`.
2. **runtime** - the test calls map operations, listed in `operations`, after the map is created and before the image
   is captured. Operations come from a small, closed set and should only be used when the behavior cannot be tested
   statically.
3. **static** - the map is created from `style.json` and the image is captured once it has loaded. This is the preferred
   kind of test and should render identically in all renderers.

Map options, such as `maxPitch` or `collisionDebug`, are set when the map is created, so they do not make a test
`runtime`; only operations do.

## Test format

Test options live in `metadata.test` of `style.json`:

| Field        | Meaning                                                        |
| ------------ | -------------------------------------------------------------- |
| `width`      | Output width in pixels (default 512)                           |
| `height`     | Output height in pixels (default 512)                          |
| `pixelRatio` | Device pixel ratio (default 1)                                 |
| `allowed`    | Allowed fraction of mismatching pixels                         |
| `operations` | `runtime` only: `[name, ...args]` steps run before the capture |

Any other field is a map option, applied when the map is created. A test of a map option or an operation that only one
renderer has belongs in that renderer's own tests, not here.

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
folders and records the commit. A test a renderer fails is a gap to fix, in the renderer or in the test.
