// Selectors for the inline font token rule, spread into no-restricted-syntax in eslint.config.mjs.
// A literal weight or size is rejected unless it is a var(--fw-*) / var(--fs-*) token. Literals are
// found directly as the value, or in ternary branches and ||/&& /?? operands at any depth; identifiers,
// template literals and computed expressions are left alone. Quoted keys ({"fontWeight": 600},
// style["fontWeight"] = 600) are matched too.
const FONT_WEIGHT_MESSAGE =
  'Inline fontWeight must be a --fw-* token, e.g. fontWeight: "var(--fw-semibold)" (FontWeightScale in src/lib/size-tokens.ts).';
const FONT_SIZE_MESSAGE =
  'Inline fontSize must be a --fs-* token, e.g. fontSize: "var(--fs-13)" (TextSizeScale in src/lib/size-tokens.ts).';

function rule(property, tokenPattern, message) {
  const notToken = `:not([value=${tokenPattern}])`;
  const wrappers = ["ConditionalExpression", "LogicalExpression"];
  const leaves = [
    { parent: "ConditionalExpression", literal: "Literal.consequent" },
    { parent: "ConditionalExpression", literal: "Literal.alternate" },
    { parent: "LogicalExpression", literal: "Literal" },
  ];
  const owners = [
    { owner: `Property:matches([key.name='${property}'], [key.value='${property}'])`, field: "value" },
    {
      owner: `AssignmentExpression:matches([left.property.name='${property}'], [left.property.value='${property}'])`,
      field: "right",
    },
  ];
  return owners
    .flatMap(({ owner, field }) => [
      `${owner} > Literal.${field}${notToken}`,
      ...wrappers.flatMap((wrapper) => [
        ...leaves
          .filter((leaf) => leaf.parent === wrapper)
          .map((leaf) => `${owner} > ${wrapper}.${field} > ${leaf.literal}${notToken}`),
        ...leaves.map((leaf) => `${owner} > ${wrapper}.${field} ${leaf.parent} > ${leaf.literal}${notToken}`),
      ]),
    ])
    .map((selector) => ({ selector, message }));
}

export const fontTokenSelectors = [
  ...rule("fontWeight", String.raw`/^var\(--fw-[a-z]+\)$/`, FONT_WEIGHT_MESSAGE),
  ...rule("fontSize", String.raw`/^var\(--fs-[a-z0-9-]+\)$/`, FONT_SIZE_MESSAGE),
];
