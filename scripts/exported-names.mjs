import ts from 'typescript';

// Every name a module exports, for the tests that hold a list to the server actions and the Device app's build, which gives each a
// call by its name (device/vite.config.mts): however it is written: export function, export async function, export const/let,
// export { handler as DELETE }, and export default.
/** @param {string} source @returns {string[]} */
export function exportedNames(source) {
  /** @type {string[]} */ const names = [];
  const exported = node => ts.canHaveModifiers(node) && (ts.getModifiers(node) || []).some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword);
  const isDefault = node => (ts.getModifiers(node) || []).some(modifier => modifier.kind === ts.SyntaxKind.DefaultKeyword);
  for (const statement of ts.createSourceFile('f.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX).statements) {
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && exported(statement)) names.push(isDefault(statement) ? 'default' : statement.name?.text || 'default');
    else if (ts.isVariableStatement(statement) && exported(statement)) for (const declaration of statement.declarationList.declarations) names.push(declaration.name.getText());
    else if (ts.isExportDeclaration(statement) && statement.exportClause && ts.isNamedExports(statement.exportClause)) for (const element of statement.exportClause.elements) names.push(element.name.text);
    else if (ts.isExportAssignment(statement)) names.push('default');
  }
  return names;
}

const isUseServer = (/** @type {ts.Statement | undefined} */ first) => !!first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === 'use server';
/** The server actions a file exports: every export when its first statement is the 'use server' directive, else each exported
 * function whose own body begins with it.
 * @param {string} source @returns {string[]} */
export function serverActions(source) {
  if (!source.includes('use server')) return [];
  const { statements } = ts.createSourceFile('f.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if (isUseServer(statements[0])) return exportedNames(source);
  const own = (/** @type {ts.Node | undefined} */ made) => !!made && (ts.isFunctionDeclaration(made) || ts.isArrowFunction(made) || ts.isFunctionExpression(made)) && !!made.body && ts.isBlock(made.body) && isUseServer(made.body.statements[0]);
  return statements.flatMap(statement => own(statement) ? exportedNames(statement.getText())
    : ts.isVariableStatement(statement) && statement.declarationList.declarations.some(({ initializer }) => own(initializer)) ? exportedNames(statement.getText()) : []);
}
