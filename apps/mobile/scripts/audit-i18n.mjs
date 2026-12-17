import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const files = [];
async function visit(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) await visit(target);
    else if (/\.(tsx|ts)$/.test(entry.name) && !/\.(test|spec)\./.test(entry.name)) files.push(target);
  }
}
await visit(root);

const findings = [];
const brandText = new Set(['SimpleCRM']); // Product brand is an approved proper noun.
const internalState = new Set(['demo', 'en', 'hi', 'mr', 'light', 'dark', 'system', 'loading', 'login', 'offline_expired', 'pin_setup', 'locked', 'open']);
const isLocalized = (node) => ts.isCallExpression(node) && ts.isIdentifier(node.expression)
  && ['t', 'tx', 'tPlural'].includes(node.expression.text);
const templateText = (node) => [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(' ');
function report(source, node, text, kind) {
  const value = String(text).trim();
  if (!/[A-Za-z]/.test(value) || brandText.has(value)) return;
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  findings.push({ file: path.relative(root, source.fileName), line: line + 1, kind, value });
}
function isUserVisibleTextChild(node) {
  let parent = node.parent;
  while (parent && !ts.isJsxElement(parent) && !ts.isJsxFragment(parent)) {
    if (ts.isJsxAttribute(parent)) return false;
    parent = parent.parent;
  }
  if (!parent || ts.isJsxFragment(parent)) return true;
  const tag = parent.openingElement.tagName;
  return ts.isIdentifier(tag) && ['Text', 'Button', 'TextInput', 'Switch', 'Pressable'].includes(tag.text);
}
function reportLiteral(source, node, kind) {
  if (ts.isStringLiteral(node)) report(source, node, node.text, kind);
  else if (ts.isTemplateExpression(node)) report(source, node, templateText(node), kind);
}

for (const file of files) {
  const text = await readFile(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  function walk(node) {
    if (ts.isJsxText(node) && isUserVisibleTextChild(node) && node.getText(source).trim()) {
      report(source, node, node.getText(source), 'JSX text');
    }
    if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name)
      && ['title', 'placeholder', 'accessibilityLabel', 'accessibilityHint'].includes(node.name.text)) {
      if (node.initializer && ts.isStringLiteral(node.initializer)) report(source, node.initializer, node.initializer.text, node.name.text);
      else if (node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression
        && (ts.isTemplateExpression(node.initializer.expression) || ts.isStringLiteral(node.initializer.expression))) {
        const expression = node.initializer.expression;
        report(source, expression, ts.isTemplateExpression(expression) ? templateText(expression) : expression.text, node.name.text);
      }
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)
      && ['setErr', 'setError', 'setFailed', 'Alert'].includes(node.expression.text)
      && node.arguments.length && (ts.isStringLiteral(node.arguments[0]) || ts.isTemplateExpression(node.arguments[0]))) {
      report(source, node.arguments[0], node.arguments[0].getText(source), 'displayed error');
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'useState'
      && node.arguments.length && (ts.isStringLiteral(node.arguments[0]) || ts.isTemplateExpression(node.arguments[0]))) {
      const initial = node.arguments[0];
      const value = ts.isTemplateExpression(initial) ? templateText(initial) : initial.text;
      if (!internalState.has(value)) report(source, initial, value, 'displayed state default');
    }
    if (ts.isJsxExpression(node) && node.expression && isUserVisibleTextChild(node)
      && !isLocalized(node.expression) && (ts.isTemplateExpression(node.expression) || ts.isStringLiteral(node.expression))) {
      const expression = node.expression;
      report(source, expression, ts.isTemplateExpression(expression) ? templateText(expression) : expression.text, 'JSX expression');
    }
    if (ts.isJsxExpression(node) && node.expression && isUserVisibleTextChild(node)) {
      const expression = node.expression;
      if (ts.isConditionalExpression(expression)) {
        reportLiteral(source, expression.whenTrue, 'conditional JSX text');
        reportLiteral(source, expression.whenFalse, 'conditional JSX text');
      }
      if (ts.isBinaryExpression(expression) && ['??', '||', '&&'].includes(expression.operatorToken.getText(source))) {
        reportLiteral(source, expression.right, 'fallback JSX text');
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(source);
}

console.log(`Confirmed hard-coded user-facing strings: ${findings.length}`);
for (const finding of findings) console.log(`${finding.file}:${finding.line}: [${finding.kind}] ${finding.value}`);
if (findings.length) process.exitCode = 1;
