# Light

The global light source.

```json
"light": {"anchor": "viewport", "color": "white", "intensity": 0.4}
```

## anchor

*Optional [enum](<https://maplibre.org/maplibre-style-spec/types/index.md#enum>). Possible values: `map`, `viewport`. Defaults to `"viewport"`.*

Whether extruded geometries are lit relative to the map or viewport.

- `map`: The position of the light source is aligned to the rotation of the map.
- `viewport`: The position of the light source is aligned to the rotation of the viewport.

  ```json
  "anchor": "map"
  ```

| SDK Support | MapLibre GL JS | MapLibre Native<br>Android | MapLibre Native<br>iOS |
| --- | --- | --- | --- |
| basic functionality | 0.27.0 | 5.1.0 | 3.6.0 |
| [`global-state`](<https://maplibre.org/maplibre-style-spec/expressions/index.md#global-state>) expression | 6.1.0 | 13.7.1 | 7.0.0 |

## position

*Optional [array](<https://maplibre.org/maplibre-style-spec/types/index.md#array>). Defaults to `[1.15,210,30]`. Supports [interpolate](<https://maplibre.org/maplibre-style-spec/expressions/index.md#interpolate>) expressions. [Transitionable](<https://maplibre.org/maplibre-style-spec/transition/index.md>).*

Position of the light source relative to lit (extruded) geometries, in `[r radial coordinate, a azimuthal angle, p polar angle]` where r indicates the distance from the center of the base of an object to its light, a indicates the position of the light relative to 0° (0° when `light.anchor` is set to `viewport` corresponds to the top of the viewport, or 0° when `light.anchor` is set to `map` corresponds to due north, and degrees proceed clockwise), and p indicates the height of the light (from 0°, directly above, to 180°, directly below).

```json
"position": [1.5, 90, 80]
```

| SDK Support | MapLibre GL JS | MapLibre Native<br>Android | MapLibre Native<br>iOS |
| --- | --- | --- | --- |
| basic functionality | 0.27.0 | 5.1.0 | 3.6.0 |
| [`global-state`](<https://maplibre.org/maplibre-style-spec/expressions/index.md#global-state>) expression | 6.1.0 | 13.7.1 | 7.0.0 |

## color

*Optional [color](<https://maplibre.org/maplibre-style-spec/types/index.md#color>). Defaults to `"#ffffff"`. Supports [interpolate](<https://maplibre.org/maplibre-style-spec/expressions/index.md#interpolate>) expressions. [Transitionable](<https://maplibre.org/maplibre-style-spec/transition/index.md>).*

Color tint for lighting extruded geometries.

| SDK Support | MapLibre GL JS | MapLibre Native<br>Android | MapLibre Native<br>iOS |
| --- | --- | --- | --- |
| basic functionality | 0.27.0 | 5.1.0 | 3.6.0 |
| [`global-state`](<https://maplibre.org/maplibre-style-spec/expressions/index.md#global-state>) expression | 6.1.0 | 13.7.1 | 7.0.0 |

## intensity

*Optional [number](<https://maplibre.org/maplibre-style-spec/types/index.md#number>) in range `[0, 1]`. Defaults to `0.5`. Supports [interpolate](<https://maplibre.org/maplibre-style-spec/expressions/index.md#interpolate>) expressions. [Transitionable](<https://maplibre.org/maplibre-style-spec/transition/index.md>).*

Intensity of lighting (on a scale from 0 to 1). Higher numbers will present as more extreme contrast. Controls the directional light; ambient lighting can be overridden independently with `ambient-intensity`.

| SDK Support | MapLibre GL JS | MapLibre Native<br>Android | MapLibre Native<br>iOS |
| --- | --- | --- | --- |
| basic functionality | 0.27.0 | 5.1.0 | 3.6.0 |
| [`global-state`](<https://maplibre.org/maplibre-style-spec/expressions/index.md#global-state>) expression | 6.1.0 | 13.7.1 | 7.0.0 |

## shadow-intensity

*Optional [number](<https://maplibre.org/maplibre-style-spec/types/index.md#number>) in range `[0, 1]`. Defaults to `0`. Supports [interpolate](<https://maplibre.org/maplibre-style-spec/expressions/index.md#interpolate>) expressions. [Transitionable](<https://maplibre.org/maplibre-style-spec/transition/index.md>).*

Intensity of shadows cast by the light (on a scale from 0 to 1). Higher numbers produce darker shadows; `0` disables shadows. **Note:** this property is experimental and not yet implemented in any SDK.

```json
"shadow-intensity": 0.5
```

| SDK Support | MapLibre GL JS | MapLibre Native<br>Android | MapLibre Native<br>iOS |
| --- | --- | --- | --- |
| basic functionality | ❌ ([\#8830](<https://github.com/maplibre/maplibre-gl-js/issues/8830>)) | ❌ ([\#4802](<https://github.com/maplibre/maplibre-native/issues/4802>)) | ❌ ([\#4802](<https://github.com/maplibre/maplibre-native/issues/4802>)) |

## ambient-color

*Optional [color](<https://maplibre.org/maplibre-style-spec/types/index.md#color>). Supports [interpolate](<https://maplibre.org/maplibre-style-spec/expressions/index.md#interpolate>) expressions. [Transitionable](<https://maplibre.org/maplibre-style-spec/transition/index.md>).*

Color tint for ambient lighting. Defaults to `color` if unspecified.

```json
"ambient-color": "#3a4a7a"
```

| SDK Support | MapLibre GL JS | MapLibre Native<br>Android | MapLibre Native<br>iOS |
| --- | --- | --- | --- |
| basic functionality | ❌ ([\#9299](<https://github.com/maplibre/maplibre-gl-js/issues/9299>)) | ❌ ([\#5251](<https://github.com/maplibre/maplibre-native/issues/5251>)) | ❌ ([\#5251](<https://github.com/maplibre/maplibre-native/issues/5251>)) |

## ambient-intensity

*Optional [number](<https://maplibre.org/maplibre-style-spec/types/index.md#number>) in range `[0, 1]`. Supports [interpolate](<https://maplibre.org/maplibre-style-spec/expressions/index.md#interpolate>) expressions. [Transitionable](<https://maplibre.org/maplibre-style-spec/transition/index.md>).*

Intensity of ambient lighting (on a scale from 0 to 1). Defaults to `1 - intensity` if unspecified.

```json
"ambient-intensity": 0.3
```

| SDK Support | MapLibre GL JS | MapLibre Native<br>Android | MapLibre Native<br>iOS |
| --- | --- | --- | --- |
| basic functionality | ❌ ([\#9299](<https://github.com/maplibre/maplibre-gl-js/issues/9299>)) | ❌ ([\#5251](<https://github.com/maplibre/maplibre-native/issues/5251>)) | ❌ ([\#5251](<https://github.com/maplibre/maplibre-native/issues/5251>)) |
