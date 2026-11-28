import {featureFilter, isExpressionFilter} from '.';

import {convertFilter} from './convert';
import {ExpressionFilterSpecification, FilterSpecification} from '../types.g';
import {Feature} from '../expression';
import {describe, test, expect, vi, beforeEach} from 'vitest';

describe('filter', () => {
    test('needGeometry is true for a filter that reads the geometry', () => {
        const polygon: GeoJSON.Polygon = {
            type: 'Polygon',
            coordinates: [
                [
                    [0, 0],
                    [5, 0],
                    [5, 5],
                    [0, 5],
                    [0, 0]
                ]
            ]
        };
        expect(featureFilter(['within', polygon], 'layers[0].filter').needGeometry).toBe(true);
        expect(featureFilter(['>=', ['zoom'], 5], 'layers[0].filter').needGeometry).toBe(false);
    });

    test('needCamera is true for a filter that reads pitch or bearing', () => {
        expect(featureFilter(['>', ['pitch'], 30], 'layers[0].filter').needCamera).toBe(true);
        expect(featureFilter(['<', ['bearing'], 90], 'layers[0].filter').needCamera).toBe(true);
        expect(featureFilter(['>=', ['zoom'], 5], 'layers[0].filter').needCamera).toBe(false);
        expect(featureFilter(undefined, 'layers[0].filter').needCamera).toBe(false);
    });

    test('getCameraIndependentFilter returns null when the filter does not read pitch or bearing', () => {
        expect(
            featureFilter(
                ['==', ['get', 'class'], 'primary'],
                'layers[0].filter'
            ).getCameraIndependentFilter()
        ).toBeNull();
        expect(
            featureFilter(undefined, 'layers[0].filter').getCameraIndependentFilter()
        ).toBeNull();
    });

    test('getCameraIndependentFilter returns the filter without its pitch condition', () => {
        const filter = featureFilter(
            ['all', ['==', ['get', 'class'], 'primary'], ['<', ['pitch'], 60]],
            'layers[0].filter'
        );
        expect(filter.needCamera).toBe(true);

        const cameraIndependent = filter.getCameraIndependentFilter();

        expect(cameraIndependent).not.toBe(filter);
        expect(cameraIndependent.needCamera).toBe(false);
        expect(
            cameraIndependent.filter({zoom: 0}, {properties: {class: 'primary'}} as any as Feature)
        ).toBe(true);
        expect(
            cameraIndependent.filter({zoom: 0}, {
                properties: {class: 'residential'}
            } as any as Feature)
        ).toBe(false);
    });

    test('getCameraIndependentFilter returns null when the same condition reads both pitch and a feature property', () => {
        const filter = featureFilter(
            ['case', ['>', ['pitch'], 60], ['==', ['get', 'class'], 'primary'], true],
            'layers[0].filter'
        );

        expect(filter.getCameraIndependentFilter()).toBeNull();
    });

    test('getCameraIndependentFilter does not take a literal "pitch" string for the pitch expression', () => {
        const cameraIndependent = featureFilter(
            [
                'all',
                ['in', ['get', 'name'], ['literal', ['pitch', 'bearing']]],
                ['<', ['pitch'], 60]
            ],
            'layers[0].filter'
        ).getCameraIndependentFilter();

        expect(
            cameraIndependent.filter({zoom: 0}, {properties: {name: 'pitch'}} as any as Feature)
        ).toBe(true);
        expect(
            cameraIndependent.filter({zoom: 0}, {properties: {name: 'other'}} as any as Feature)
        ).toBe(false);
    });

    test('getCameraIndependentFilter returns null when a pitch condition reads a feature property inside collator options', () => {
        const filter = featureFilter(
            ['==', ['to-string', ['pitch']], '0', ['collator', {locale: ['get', 'lang']}]],
            'layers[0].filter'
        );

        expect(filter.getCameraIndependentFilter()).toBeNull();
    });
});

describe('getGlobalStateRefs', () => {
    test('returns global-state keys', () => {
        const filter = featureFilter(['==', ['global-state', 'x'], ['zoom']], 'layers[0].filter');
        expect(filter.getGlobalStateRefs()).toEqual(new Set(['x']));
    });
});

describe('legacy filter detection', () => {
    test('definitely legacy filters', () => {
        // Expressions with more than two arguments.
        expect(isExpressionFilter(['in', 'color', 'red', 'blue'])).toBeFalsy();

        // Expressions where the second argument is not a string or array.
        expect(isExpressionFilter(['in', 'value', 42])).toBeFalsy();
        expect(isExpressionFilter(['in', 'value', true])).toBeFalsy();
    });

    test('ambiguous value', () => {
        // Should err on the side of reporting as a legacy filter. Style authors can force filters
        // by using a literal expression as the first argument.
        expect(isExpressionFilter(['in', 'color', 'red'])).toBeFalsy();
    });

    test('definitely expressions', () => {
        expect(isExpressionFilter(['in', ['get', 'color'], 'reddish'])).toBeTruthy();
        expect(isExpressionFilter(['in', ['get', 'color'], ['red', 'blue']])).toBeTruthy();
        expect(isExpressionFilter(['in', 42, 42])).toBeTruthy();
        expect(isExpressionFilter(['in', true, true])).toBeTruthy();
        expect(isExpressionFilter(['in', 'red', ['get', 'colors']])).toBeTruthy();
    });
});

describe('convert legacy filters to expressions', () => {
    beforeEach(() => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    test('mimic legacy type mismatch semantics', () => {
        const filter = [
            'any',
            ['all', ['>', 'y', 0], ['>', 'y', 0]],
            ['>', 'x', 0]
        ] as FilterSpecification;

        const converted = convertFilter(filter);
        const f = featureFilter(converted, 'layers[0].filter').filter;

        expect(f({zoom: 0}, {properties: {x: 0, y: 1, z: 1}} as any as Feature)).toBe(true);
        expect(f({zoom: 0}, {properties: {x: 1, y: 0, z: 1}} as any as Feature)).toBe(true);
        expect(f({zoom: 0}, {properties: {x: 0, y: 0, z: 1}} as any as Feature)).toBe(false);
        expect(f({zoom: 0}, {properties: {x: null, y: 1, z: 1}} as any as Feature)).toBe(true);
        expect(f({zoom: 0}, {properties: {x: 1, y: null, z: 1}} as any as Feature)).toBe(true);
        expect(f({zoom: 0}, {properties: {x: null, y: null, z: 1}} as any as Feature)).toBe(false);
    });

    test('flattens nested, single child all expressions', () => {
        const filter: FilterSpecification = [
            'all',
            ['in', '$type', 'Polygon', 'LineString', 'Point'],
            ['all', ['in', 'type', 'island']]
        ];

        const expected: FilterSpecification = [
            'all',
            ['match', ['geometry-type'], ['LineString', 'Point', 'Polygon'], true, false],
            ['match', ['get', 'type'], ['island'], true, false]
        ];

        const converted = convertFilter(filter);
        expect(converted).toEqual(expected);
    });

    test('removes duplicates when outputting match expressions', () => {
        const filter = ['in', '$id', 1, 2, 3, 2, 1] as FilterSpecification;

        const expected = ['match', ['id'], [1, 2, 3], true, false];

        const converted = convertFilter(filter);
        expect(converted).toEqual(expected);
    });
});

describe('legacy filter tests', () => {
    for (const createFilterExpr of [
        (f?: FilterSpecification) => featureFilter(f, 'layers[0].filter'),
        (f?: FilterSpecification) => featureFilter(convertFilter(f), 'layers[0].filter')
    ]) {
        test('degenerate', () => {
            expect((createFilterExpr() as any).filter()).toBe(true);
            expect((createFilterExpr(undefined) as any).filter()).toBe(true);
            expect((createFilterExpr(null) as any).filter()).toBe(true);
        });

        test('==, string', () => {
            const f = createFilterExpr(['==', 'foo', 'bar']).filter;
            expect(f({zoom: 0}, {properties: {foo: 'bar'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 'baz'}} as any as Feature)).toBe(false);
        });

        test('==, number', () => {
            const f = createFilterExpr(['==', 'foo', 0]).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(false);
        });

        test('==, null', () => {
            const f = createFilterExpr(['==', 'foo', null]).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(true);
            // t.equal(f({zoom: 0}, {properties: {foo: undefined}}), false);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(false);
        });

        test('==, $type', () => {
            const f = createFilterExpr(['==', '$type', 'LineString']).filter;
            expect(f({zoom: 0}, {type: 1} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {type: 2} as any as Feature)).toBe(true);
        });

        test('==, $id', () => {
            const f = createFilterExpr(['==', '$id', 1234]).filter;

            expect(f({zoom: 0}, {id: 1234} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {id: '1234'} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {id: 1234}} as any as Feature)).toBe(false);
        });

        test('!=, string', () => {
            const f = createFilterExpr(['!=', 'foo', 'bar']).filter;
            expect(f({zoom: 0}, {properties: {foo: 'bar'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 'baz'}} as any as Feature)).toBe(true);
        });

        test('!=, number', () => {
            const f = createFilterExpr(['!=', 'foo', 0]).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(true);
        });

        test('!=, null', () => {
            const f = createFilterExpr(['!=', 'foo', null]).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            // t.equal(f({zoom: 0}, {properties: {foo: undefined}}), true);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(true);
        });

        test('!=, $type', () => {
            const f = createFilterExpr(['!=', '$type', 'LineString']).filter;
            expect(f({zoom: 0}, {type: 1} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {type: 2} as any as Feature)).toBe(false);
        });

        test('<, number', () => {
            const f = createFilterExpr(['<', 'foo', 0]).filter;
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: -1}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '-1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(false);
        });

        test('<, string', () => {
            const f = createFilterExpr(['<', 'foo', '0']).filter;
            expect(f({zoom: 0}, {properties: {foo: -1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '-1'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
        });

        test('<=, number', () => {
            const f = createFilterExpr(['<=', 'foo', 0]).filter;
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: -1}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '-1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(false);
        });

        test('<=, string', () => {
            const f = createFilterExpr(['<=', 'foo', '0']).filter;
            expect(f({zoom: 0}, {properties: {foo: -1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '-1'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
        });

        test('>, number', () => {
            const f = createFilterExpr(['>', 'foo', 0]).filter;
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: -1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '-1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(false);
        });

        test('>, string', () => {
            const f = createFilterExpr(['>', 'foo', '0']).filter;
            expect(f({zoom: 0}, {properties: {foo: -1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '1'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '-1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
        });

        test('>=, number', () => {
            const f = createFilterExpr(['>=', 'foo', 0]).filter;
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: -1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '-1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(false);
        });

        test('>=, string', () => {
            const f = createFilterExpr(['>=', 'foo', '0']).filter;
            expect(f({zoom: 0}, {properties: {foo: -1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '1'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '-1'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
        });

        test('in, degenerate', () => {
            const f = createFilterExpr(['in', 'foo']).filter;
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
        });

        test('in, string', () => {
            const f = createFilterExpr(['in', 'foo', '0']).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(false);
        });

        test('in, number', () => {
            const f = createFilterExpr(['in', 'foo', 0]).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
        });

        test('in, null', () => {
            const f = createFilterExpr(['in', 'foo', null]).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(true);
            // t.equal(f({zoom: 0}, {properties: {foo: undefined}}), false);
        });

        test('in, multiple', () => {
            const f = createFilterExpr(['in', 'foo', 0, 1]).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 3}} as any as Feature)).toBe(false);
        });

        test('in, large_multiple', () => {
            const values = Array.from({length: 2000}).map(Number.call, Number);
            values.reverse();
            const f = createFilterExpr(
                ['in', 'foo'].concat(values) as any as FilterSpecification
            ).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 1999}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 2000}} as any as Feature)).toBe(false);
        });

        test('in, large_multiple, heterogeneous', () => {
            const values = Array.from({length: 2000}).map(Number.call, Number);
            values.push('a');
            values.unshift('b');
            const f = createFilterExpr(
                ['in', 'foo'].concat(values) as any as FilterSpecification
            ).filter;
            expect(f({zoom: 0}, {properties: {foo: 'b'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 'a'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 1999}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 2000}} as any as Feature)).toBe(false);
        });

        test('in, $type', () => {
            const f = createFilterExpr(['in', '$type', 'LineString', 'Polygon']).filter;
            expect(f({zoom: 0}, {type: 1} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {type: 2} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {type: 3} as any as Feature)).toBe(true);

            const f1 = createFilterExpr(['in', '$type', 'Polygon', 'LineString', 'Point']).filter;
            expect(f1({zoom: 0}, {type: 1} as any as Feature)).toBe(true);
            expect(f1({zoom: 0}, {type: 2} as any as Feature)).toBe(true);
            expect(f1({zoom: 0}, {type: 3} as any as Feature)).toBe(true);
        });

        test('!in, degenerate', () => {
            const f = createFilterExpr(['!in', 'foo']).filter;
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);
        });

        test('!in, string', () => {
            const f = createFilterExpr(['!in', 'foo', '0']).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(true);
        });

        test('!in, number', () => {
            const f = createFilterExpr(['!in', 'foo', 0]).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(true);
        });

        test('!in, null', () => {
            const f = createFilterExpr(['!in', 'foo', null]).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            // t.equal(f({zoom: 0}, {properties: {foo: undefined}}), true);
        });

        test('!in, multiple', () => {
            const f = createFilterExpr(['!in', 'foo', 0, 1]).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 3}} as any as Feature)).toBe(true);
        });

        test('!in, large_multiple', () => {
            const f = createFilterExpr(
                ['!in', 'foo'].concat(
                    Array.from({length: 2000}).map(Number.call, Number)
                ) as any as FilterSpecification
            ).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 1999}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 2000}} as any as Feature)).toBe(true);
        });

        test('!in, $type', () => {
            const f = createFilterExpr(['!in', '$type', 'LineString', 'Polygon']).filter;
            expect(f({zoom: 0}, {type: 1} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {type: 2} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {type: 3} as any as Feature)).toBe(false);
        });

        test('any', () => {
            const f1 = createFilterExpr(['any']).filter;
            expect(f1({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);

            const f2 = createFilterExpr(['any', ['==', 'foo', 1]]).filter;
            expect(f2({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);

            const f3 = createFilterExpr(['any', ['==', 'foo', 0]]).filter;
            expect(f3({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);

            const f4 = createFilterExpr(['any', ['==', 'foo', 0], ['==', 'foo', 1]]).filter;
            expect(f4({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);
        });

        test('all', () => {
            const f1 = createFilterExpr(['all']).filter;
            expect(f1({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);

            const f2 = createFilterExpr(['all', ['==', 'foo', 1]]).filter;
            expect(f2({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);

            const f3 = createFilterExpr(['all', ['==', 'foo', 0]]).filter;
            expect(f3({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);

            const f4 = createFilterExpr(['all', ['==', 'foo', 0], ['==', 'foo', 1]]).filter;
            expect(f4({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
        });

        test('none', () => {
            const f1 = createFilterExpr(['none']).filter;
            expect(f1({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);

            const f2 = createFilterExpr(['none', ['==', 'foo', 1]]).filter;
            expect(f2({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);

            const f3 = createFilterExpr(['none', ['==', 'foo', 0]]).filter;
            expect(f3({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);

            const f4 = createFilterExpr(['none', ['==', 'foo', 0], ['==', 'foo', 1]]).filter;
            expect(f4({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
        });

        test('has', () => {
            const f = createFilterExpr(['has', 'foo']).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: true}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(true);
            // null is a valid JSON value, property exists
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(true);
            // undefined means the property was never set, treated as absent
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(false);
        });

        test('!has', () => {
            const f = createFilterExpr(['!has', 'foo']).filter;
            expect(f({zoom: 0}, {properties: {foo: 0}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: 1}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: '0'}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            expect(f({zoom: 0}, {properties: {foo: false}} as any as Feature)).toBe(false);
            // null is a valid JSON value, property exists
            expect(f({zoom: 0}, {properties: {foo: null}} as any as Feature)).toBe(false);
            // undefined means the property was never set, treated as absent
            expect(f({zoom: 0}, {properties: {foo: undefined}} as any as Feature)).toBe(true);
            expect(f({zoom: 0}, {properties: {}} as any as Feature)).toBe(true);
        });

        test('pure legacy filter using `has` still matches the right features', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            warn.mockClear();

            const filter = [
                'all',
                ['==', '$type', 'LineString'],
                ['all', ['==', 'class', 'rail'], ['has', 'service']]
            ] as unknown as FilterSpecification;
            const f = createFilterExpr(filter).filter;

            expect(warn).not.toHaveBeenCalled();

            const feature = (properties: Record<string, string>) =>
                ({type: 'LineString', properties}) as any as Feature;
            expect(f({zoom: 0}, feature({class: 'rail', service: 'yard'}))).toBe(true);
            expect(f({zoom: 0}, feature({class: 'rail'}))).toBe(false);
            expect(f({zoom: 0}, feature({class: 'road', service: 'yard'}))).toBe(false);
        });
    }
});

describe('global-state in filter', () => {
    test('basic global-state equality filter', () => {
        const globalState = {activeId: 'track1'};
        const ff = featureFilter(
            ['==', ['get', 'id'], ['global-state', 'activeId']] as ExpressionFilterSpecification,
            'layers[0].filter',
            globalState
        );
        const f = ff.filter;

        expect(ff.getGlobalStateRefs()).toEqual(new Set(['activeId']));
        expect(f({zoom: 0}, {properties: {id: 'track1'}} as any as Feature)).toBe(true);
        expect(f({zoom: 0}, {properties: {id: 'track2'}} as any as Feature)).toBe(false);
    });

    test('global-state filter updates reactively when state is mutated', () => {
        const globalState: Record<string, any> = {activeId: 'none'};
        const ff = featureFilter(
            ['==', ['get', 'id'], ['global-state', 'activeId']] as ExpressionFilterSpecification,
            'layers[0].filter',
            globalState
        );
        const f = ff.filter;

        // Initially no match
        expect(f({zoom: 0}, {properties: {id: 'track1'}} as any as Feature)).toBe(false);

        // Mutate global state (simulates setGlobalStateProperty)
        globalState.activeId = 'track1';

        // Filter should now match
        expect(f({zoom: 0}, {properties: {id: 'track1'}} as any as Feature)).toBe(true);
        expect(f({zoom: 0}, {properties: {id: 'track2'}} as any as Feature)).toBe(false);
    });

    test('global-state in case filter expression', () => {
        const globalState = {activeId: 'track1'};
        const isActive = [
            '==',
            ['get', 'id'],
            ['global-state', 'activeId']
        ] as ExpressionFilterSpecification;
        const ff = featureFilter(
            [
                'case',
                isActive,
                true,
                ['any', ['==', ['get', 'role'], 'start'], ['==', ['get', 'role'], 'end']]
            ] as ExpressionFilterSpecification,
            'layers[0].filter',
            globalState
        );
        const f = ff.filter;

        // Active track: all roles pass
        expect(f({zoom: 0}, {properties: {id: 'track1', role: 'mid'}} as any as Feature)).toBe(
            true
        );
        expect(f({zoom: 0}, {properties: {id: 'track1', role: 'insert'}} as any as Feature)).toBe(
            true
        );
        expect(f({zoom: 0}, {properties: {id: 'track1', role: 'start'}} as any as Feature)).toBe(
            true
        );

        // Inactive track: only start/end pass
        expect(f({zoom: 0}, {properties: {id: 'track2', role: 'mid'}} as any as Feature)).toBe(
            false
        );
        expect(f({zoom: 0}, {properties: {id: 'track2', role: 'insert'}} as any as Feature)).toBe(
            false
        );
        expect(f({zoom: 0}, {properties: {id: 'track2', role: 'start'}} as any as Feature)).toBe(
            true
        );
        expect(f({zoom: 0}, {properties: {id: 'track2', role: 'end'}} as any as Feature)).toBe(
            true
        );
    });

    test('isExpressionFilter recognizes filters mixing $type with expression operators', () => {
        // This is the exact pattern from issue #1544:
        // ['all', ['==', '$type', 'Point'], ['case', isActive, true, fallback]]
        const isActive = [
            '==',
            ['get', 'id'],
            ['global-state', 'activeTrackId']
        ] as ExpressionFilterSpecification;
        const filter = [
            'all',
            ['==', '$type', 'Point'],
            [
                'case',
                isActive,
                true,
                ['any', ['==', ['get', 'role'], 'start'], ['==', ['get', 'role'], 'end']]
            ]
        ] as ExpressionFilterSpecification;

        // isExpressionFilter used to return false because ['==', '$type', 'Point']
        // looks like a legacy filter (3 args, no arrays), causing the whole filter
        // to be sent through convertFilter which silently mangles expression
        // operators before the explicit mixed-syntax diagnostic can run.
        expect(isExpressionFilter(filter)).toBe(true);
    });

    test('mixed filter warns about unsupported legacy special-key operators', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const filter = [
            'all',
            ['>', '$type', 'Point'],
            ['==', ['global-state', 'active'], true]
        ] as ExpressionFilterSpecification;

        expect(() => featureFilter(filter, 'layers[0].filter', {active: true})).not.toThrow();
        expect(console.warn).toHaveBeenCalledWith(
            'layers[0].filter[1]: "$type" cannot be use with operator ">"'
        );
    });

    test('none is never an expression, so it is always converted from legacy syntax', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const globalState = {activeTrackId: 'track1'};
        const isActive = [
            '==',
            ['get', 'id'],
            ['global-state', 'activeTrackId']
        ] as ExpressionFilterSpecification;
        const filter = [
            'none',
            ['==', '$type', 'Polygon'],
            ['case', isActive, true, false]
        ] as unknown as ExpressionFilterSpecification;

        expect(isExpressionFilter(filter)).toBe(false);
        expect(() => featureFilter(filter, 'layers[0].filter', globalState)).not.toThrow();
    });

    test('suggests a valid expression for mixed "$type" != filter', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const filter = [
            'all',
            ['!=', '$type', 'LineString'],
            ['==', ['global-state', 'active'], true]
        ] as unknown as ExpressionFilterSpecification;

        expect(() => featureFilter(filter, 'layers[0].filter', {active: true})).not.toThrow();
        expect(console.warn).toHaveBeenCalledWith(
            'layers[0].filter[1]: Mixing deprecated filter syntax with expression syntax is not supported. Replace ["!=","$type","LineString"] with ["!=",["geometry-type"],"LineString"].'
        );
    });
});
