// Reads the site's own JavaScript, without running it, for arithmetic that
// produces a score. Minifiers rename variables but keep property names.

import { parse } from 'acorn';
import { full } from 'acorn-walk';

const SCORE = /(score|scoring|ranking|weighted|propensity|relevance|affinity|churn|ltv|lifetime_?value|decay|gravity|popularity|engagement|lead_?grade)/i;
const NOT_SCORE = /(font|stroke|line|underscore|border|scroll|z_?index|specificity|z_?score_?css|highscore_?css)/i;

const nameOf = (n) => (n?.type === 'Identifier' ? n.name : n?.type === 'Literal' ? String(n.value) : n?.type === 'MemberExpression' ? nameOf(n.property) : '');

function arithmetic(node) {
  let ops = 0, numbers = 0, fields = 0, multiply = false;
  full(node, (n) => {
    if (n.type === 'BinaryExpression' && /^(\*|\/|\+|-|\*\*)$/.test(n.operator)) {
      ops++;
      if (/^(\*|\/|\*\*)$/.test(n.operator)) multiply = true;
    }
    if (n.type === 'Literal' && typeof n.value === 'number' && ![0, 1].includes(n.value)) numbers++;
    if (n.type === 'MemberExpression' && !n.computed && n.object.name !== 'Math') fields++;
    if (n.type === 'Literal' && typeof n.value === 'string') ops -= 0.5;
  });
  return multiply && ops >= 2 && numbers >= 2 && fields >= 2;
}

/** `weights: { clicks: 0.5, rating: 0.3 }` style tables. */
function weightTable(node) {
  if (node?.type !== 'ObjectExpression' || node.properties.length < 2 || node.properties.length > 30) return false;
  if (node.properties.some((p) => /bold/i.test(nameOf(p.key)))) return false;
  return node.properties.every((p) => p.value && ((p.value.type === 'Literal' && typeof p.value.value === 'number') ||
    (p.value.type === 'UnaryExpression' && p.value.argument.type === 'Literal' && typeof p.value.argument.value === 'number')));
}

export function findFormulas(source, where) {
  let tree;
  try { tree = parse(source, { ecmaVersion: 'latest', sourceType: 'module', allowReturnOutsideFunction: true, allowHashBang: true }); }
  catch {
    try { tree = parse(source, { ecmaVersion: 'latest', sourceType: 'script' }); } catch { return []; }
  }
  const out = [];
  const consider = (name, node) => {
    if (!name || !node || NOT_SCORE.test(name)) return;
    const table = /weights?$/i.test(name) && weightTable(node);
    if (!table && !(SCORE.test(name) && node.end - node.start < 2500 && arithmetic(node))) return;
    // Inner parts are visited first, so skip a wrapper around something already found.
    if (out.some((o) => o.start >= node.start && o.end <= node.end)) return;
    out.push({ name, kind: table ? 'weights' : 'formula', start: node.start, end: node.end, where, code: source.slice(node.start, node.end).replace(/\s+/g, ' ').slice(0, 420) });
  };
  full(tree, (n) => {
    if (n.type === 'VariableDeclarator') consider(nameOf(n.id), n.init);
    else if (n.type === 'AssignmentExpression') consider(nameOf(n.left), n.right);
    else if (n.type === 'Property' && n.value) consider(nameOf(n.key), n.value);
    else if (n.type === 'FunctionDeclaration') consider(nameOf(n.id), n.body);
    else if (n.type === 'MethodDefinition') consider(nameOf(n.key), n.value.body);
  });
  return out.map(({ start, end, ...rest }) => rest);
}
