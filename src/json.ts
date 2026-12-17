import ts from 'typescript';

export const assertNoDuplicateJsonMembers = (text: string, label: string): void => {
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const names = new Set<string>();
      for (const property of node.properties) {
        if (!ts.isPropertyAssignment(property) || !ts.isStringLiteral(property.name)) {
          throw new Error(`Invalid ${label}: JSON member`);
        }
        const key = property.name.text;
        if (names.has(key)) throw new Error(`Invalid ${label}: duplicate member ${key}`);
        names.add(key);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.parseJsonText(`${label}.json`, text));
};

export const parseJson = (input: string | Uint8Array, label: string): unknown => {
  const text =
    typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(input);
  const value: unknown = JSON.parse(text);
  assertNoDuplicateJsonMembers(text, label);
  return value;
};
