import path from 'path';
import fs from 'fs';
import {globSync} from 'glob';
import {
    createExpression,
    createPropertyExpression,
    isFunction,
    convertFunction,
    toString,
    ICanonicalTileID,
    StylePropertyExpression,
    StylePropertySpecification,
    StyleExpression,
    GlobalProperties,
    Feature
} from '../../../src';
import {ExpressionParsingError} from '../../../src/expression/parsing_error';
import {
    isFeatureConstant,
    isGlobalPropertyConstant
} from '../../../src/expression/compound_expression';
import v8 from '../../../src/reference/v8.json' with {type: 'json'};
import {RuntimeError} from '../../../src/expression/runtime_error';
import type {Type} from '../../../src/expression/types';
import type {Expression} from '../../../src/expression/expression';
import {getGeometry} from '../../lib/geometry';
import {deepEqual, stripPrecision} from '../../lib/json-diff';
import {describe, expect, test} from 'vitest';

const DECIMAL_SIGNIFICANT_FIGURES = 6;

const ROOT_KEY = 'layers[0].paint.some-property';

const FILTER_ROOT_KEY = 'layers[0].filter';

type Mutable<T> = {
    -readonly [K in keyof T]: T[K];
};

/** The spec of a layer's `filter` in `v8.json`, which makes a fixture's expression a layer filter. */
type FilterSpec = {type: 'filter'};

type ExpressionFixture = {
    /** The property the expression is the value of, or a {@link FilterSpec} to make it a layer filter instead. */
    propertySpec?: Partial<StylePropertySpecification> | FilterSpec;
    expression: any[];
    inputs?: FixtureInput[];
    globalState?: Record<string, any>;
    /** Evaluate as renderers do, falling back to the property's default when the expression has no value. */
    useDefault?: boolean;
    expected?: FixtureResult;
};

type FixtureInput = [
    Partial<GlobalProperties> & {
        availableImages?: string[];
        canonicalID?: {
            z: number;
            x: number;
            y: number;
        };
    },
    {
        properties?: Record<string, any>;
        featureState?: Record<string, any>;
        id?: any;
        geometry?:
            | GeoJSON.Point
            | GeoJSON.MultiPoint
            | GeoJSON.LineString
            | GeoJSON.MultiLineString
            | GeoJSON.Polygon
            | GeoJSON.MultiPolygon;
    }
];

type FixtureResult = FixtureErrorResult | FixtureSuccessResult;
type FixtureErrorResult = {
    compiled: CompilationErrorResult;
};
type FixtureSuccessResult = {
    compiled: CompilationSuccessResult;
    outputs: EvaluationOutput[];
};

type CompilationErrorResult = {
    result: 'error';
    errors: {
        key: string;
        error: string;
    }[];
};
type CompilationSuccessResult = {
    result: 'success';
    isFeatureConstant: boolean;
    isZoomConstant: boolean;
    type: string;
};

type EvaluationOutput = EvaluationErrorOutput | EvaluationSuccessOutput;
type EvaluationErrorOutput = {
    error: string;
};
type EvaluationSuccessOutput = any;

const expressionTestFileNames = globSync('**/test.json', {cwd: __dirname});
describe('expression', () => {
    for (const expressionTestFileName of expressionTestFileNames) {
        test(expressionTestFileName, () => {
            const fixturePath = path.join(__dirname, expressionTestFileName);
            const fixture: ExpressionFixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

            const spec = getCompletePropertySpec(fixture.propertySpec);
            const result = evaluateFixture(fixture, spec);

            if (process.env.UPDATE) {
                fixture.expected = isFixtureErrorResult(result)
                    ? result
                    : {
                          compiled: result.compiled,
                          outputs: stripPrecision(result.outputs, DECIMAL_SIGNIFICANT_FIGURES)
                      };
                if (fixture.propertySpec) {
                    fixture.propertySpec = spec;
                }

                fs.writeFileSync(fixturePath, `${JSON.stringify(fixture, null, 2)}\n`);
                return;
            }

            const expected = fixture.expected as FixtureResult;

            const compileOk = deepEqual(
                result.compiled,
                expected.compiled,
                DECIMAL_SIGNIFICANT_FIGURES
            );
            try {
                expect(compileOk).toBeTruthy();
            } catch {
                throw new Error(
                    `Compilation Failed:\nExpected ${JSON.stringify(expected.compiled)}\nResult   ${JSON.stringify(result.compiled)}`
                );
            }

            const resultOutputs = (result as any).outputs;
            const expectedOutputs = (expected as any).outputs;
            const evalOk =
                compileOk && deepEqual(resultOutputs, expectedOutputs, DECIMAL_SIGNIFICANT_FIGURES);
            try {
                expect(evalOk).toBeTruthy();
            } catch {
                throw new Error(
                    `Evaluation Failed:\nExpected ${JSON.stringify(expectedOutputs)}\nResult   ${JSON.stringify(resultOutputs)}`
                );
            }
        });
    }
});

function getCompletePropertySpec(
    propertySpec: ExpressionFixture['propertySpec']
): StylePropertySpecification | FilterSpec {
    if (isFilterSpec(propertySpec)) {
        return propertySpec;
    }
    const spec = propertySpec === undefined ? {} : {...propertySpec};
    if (!spec['property-type']) {
        spec['property-type'] = 'data-driven';
    }
    if (!spec['expression']) {
        spec['expression'] = {
            interpolated: true,
            parameters: ['zoom', 'feature']
        };
    }
    return spec as StylePropertySpecification;
}

/** Whether the fixture's spec makes its expression a layer filter rather than a property value. */
function isFilterSpec(
    propertySpec: ExpressionFixture['propertySpec'] | StylePropertySpecification
): propertySpec is FilterSpec {
    return propertySpec?.type === 'filter';
}

/**
 * Compiles the fixture's expression and evaluates it against each input. A filter spec compiles it the way
 * `featureFilter` compiles a layer filter, which allows what a property value does not: `zoom` outside a curve, and
 * `pitch`, `bearing` and `distance-from-camera`. Any other spec compiles it as the value of the property the spec describes.
 */
function evaluateFixture(
    fixture: ExpressionFixture,
    spec: StylePropertySpecification | FilterSpec
): FixtureResult {
    const isFilter = isFilterSpec(spec);
    const expression = isFilter
        ? createExpression(
              fixture.expression,
              FILTER_ROOT_KEY,
              v8.filter as StylePropertySpecification,
              fixture.globalState
          )
        : createPropertyExpression(
              isFunction(fixture.expression)
                  ? convertFunction(fixture.expression, spec)
                  : fixture.expression,
              ROOT_KEY,
              spec,
              fixture.globalState
          );

    if (expression.result === 'error') {
        return {
            compiled: getCompilationErrorResult(expression.value)
        };
    }
    const parsed = getParsedExpression(expression.value);
    return {
        compiled: {
            result: 'success',
            isFeatureConstant: isFeatureConstant(parsed),
            isZoomConstant: isGlobalPropertyConstant(parsed, ['zoom']),
            type: toString(parsed.type)
        },
        outputs:
            fixture.inputs === undefined
                ? []
                : evaluateExpression(
                      fixture.inputs,
                      expression.value as Pick<
                          StyleExpression,
                          'evaluate' | 'evaluateWithoutErrorHandling'
                      >,
                      parsed.type,
                      isFilter ? FILTER_ROOT_KEY : ROOT_KEY,
                      fixture.useDefault
                  )
    };
}

/** The parsed expression that a compiled filter or property value evaluates. */
function getParsedExpression(compiled: StyleExpression | StylePropertyExpression): Expression {
    return compiled instanceof StyleExpression
        ? compiled.expression
        : ((compiled as any)._styleExpression as StyleExpression).expression;
}

function getCompilationErrorResult(
    parsingErrors: ExpressionParsingError[]
): CompilationErrorResult {
    return {
        result: 'error',
        errors: parsingErrors.map((err) => ({
            key: err.key,
            error: err.message
        }))
    };
}

function evaluateExpression(
    inputs: FixtureInput[],
    expression: Pick<StyleExpression, 'evaluate' | 'evaluateWithoutErrorHandling'>,
    type: Type,
    rootKey: string,
    useDefault?: boolean
): EvaluationOutput[] {
    const outputs: EvaluationOutput[] = [];

    for (const input of inputs) {
        const {availableImages, canonicalID} = input[0];
        const {featureState, geometry, id, properties} = input[1];

        const canonical = (canonicalID ?? null) as ICanonicalTileID | null;
        const feature: Partial<Mutable<Feature>> = {
            properties: properties ?? {}
        };
        if (id !== undefined) {
            feature.id = id;
        }
        if (geometry !== undefined) {
            if (canonical !== null) {
                getGeometry(feature, geometry, canonical);
            } else {
                feature.type = geometry.type;
            }
        }

        try {
            let value = useDefault
                ? expression.evaluate(
                      input[0] as GlobalProperties,
                      feature as Feature,
                      featureState ?? {},
                      canonical as ICanonicalTileID,
                      availableImages ?? []
                  )
                : expression.evaluateWithoutErrorHandling(
                      input[0] as GlobalProperties,
                      feature as Feature,
                      featureState ?? {},
                      canonical as ICanonicalTileID,
                      availableImages ?? []
                  );
            if (type.kind === 'color') {
                value = [value.r, value.g, value.b, value.a];
            }
            outputs.push(value);
        } catch (error) {
            const path = error instanceof RuntimeError ? error.path : '';
            const message = error instanceof RuntimeError ? error.toJSON() : error.message;
            outputs.push({
                error: `${rootKey}${path}: ${message}`
            });
        }
    }
    return outputs;
}

function isFixtureErrorResult(fixtureResult: FixtureResult): fixtureResult is FixtureErrorResult {
    return fixtureResult.compiled.result === 'error';
}
