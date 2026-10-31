import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lint } from '@google/design.md/linter';
import ts from 'typescript';

const frontend = fileURLToPath(new URL('../', import.meta.url));
const sourcePath = path.resolve(frontend, '../DESIGN.md');
const outputPath = path.resolve(frontend, 'src/theme/tokens.generated.ts');
const mode = process.argv[2];
const groups = ['colors', 'typography', 'spacing', 'rounded', 'components'];
const ordered = entries => Object.fromEntries([...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));

function nativeValue(value) {
  if (typeof value !== 'object' || value === null) return value;
  if (value.type === 'color') {
    return value.a !== undefined && value.a < 1
      ? `rgba(${value.r}, ${value.g}, ${value.b}, ${value.a})`
      : value.hex.toUpperCase();
  }
  if (value.type === 'dimension') {
    if (value.unit !== 'px' || !Number.isFinite(value.value)) {
      throw new Error(`RN 토큰은 px 단위만 지원합니다: ${value.value}${value.unit}`);
    }
    // DESIGN.md px means a React Native logical unit. Never multiply by PixelRatio.
    return value.value;
  }
  if (value.type === 'typography') {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === 'type' || item === undefined) continue;
      // Leaving fontFamily unset preserves both platforms' existing default font.
      if (key === 'fontFamily' && item === 'system-ui') continue;
      if (!['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'].includes(key)) {
        throw new Error(`RN에서 지원하도록 매핑하지 않은 글꼴 속성: ${key}`);
      }
      result[key] = nativeValue(item);
    }
    return ordered(Object.entries(result));
  }
  throw new Error(`지원하지 않는 디자인 토큰 형식: ${value.type}`);
}

function nativeComponent(component) {
  if (component.unresolvedRefs.length) throw new Error(`참조를 찾을 수 없습니다: ${component.unresolvedRefs.join(', ')}`);
  const result = component.properties.has('typography')
    ? { ...nativeValue(component.properties.get('typography')) }
    : {};
  if (component.properties.has('size')) {
    result.width = result.height = nativeValue(component.properties.get('size'));
  }
  for (const [key, value] of component.properties) {
    if (key === 'typography' || key === 'size') continue;
    if (!['backgroundColor', 'textColor', 'rounded', 'padding', 'width', 'height'].includes(key)) {
      throw new Error(`RN 컴포넌트 변환을 정의해야 하는 속성: ${key}`);
    }
    const nativeKey = key === 'textColor' ? 'color' : key === 'rounded' ? 'borderRadius' : key;
    result[nativeKey] = nativeValue(value);
  }
  return ordered(Object.entries(result));
}

function render(report, source) {
  const result = {};
  for (const group of groups) {
    const entries = report.designSystem[group];
    if (!entries?.size) throw new Error(`DESIGN.md의 ${group} 토큰이 비어 있습니다.`);
    result[group] = ordered([...entries].map(([key, value]) => [
      key, group === 'components' ? nativeComponent(value) : nativeValue(value),
    ]));
  }
  const hash = createHash('sha256').update(source).digest('hex');
  return `// Generated from /DESIGN.md by npm run design:generate. Do not edit.\n// Source SHA-256: ${hash}\n\nexport const tokens = ${JSON.stringify(result, null, 2)} as const;\n`;
}

const colorNames = new Set(`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(' '));

function isColorLiteral(value) {
  const text = value.trim().toLowerCase();
  // transparent and SVG none intentionally remain legal.
  return /^(?:#[\da-f]{3,4}|#[\da-f]{6}|#[\da-f]{8})$/i.test(text)
    || /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)$/i.test(text)
    || colorNames.has(text);
}

async function sourceFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(file));
    else if (/\.[cm]?[jt]sx?$/.test(entry.name) && file !== outputPath) files.push(file);
  }
  return files.sort();
}

async function findInlineColors() {
  const findings = [];
  const files = [...await sourceFiles(path.join(frontend, 'src')), path.join(frontend, 'App.js'), path.join(frontend, 'index.js')];
  for (const file of files) {
    const content = await readFile(file, 'utf8');
    const kind = /\.(?:tsx|jsx|js)$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const ast = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, kind);
    const visit = node => {
      // Examine actual code strings, not comments, documentation or SVG coordinates.
      // A palette key such as tokens.colors['navy'] is a reference, not a literal color.
      const referenceKey = node.parent && ts.isElementAccessExpression(node.parent) && node.parent.argumentExpression === node;
      const propertyKey = node.parent && (ts.isPropertyAssignment(node.parent) || ts.isPropertySignature(node.parent)) && node.parent.name === node;
      if (ts.isStringLiteralLike(node) && !referenceKey && !propertyKey && isColorLiteral(node.text)) {
        const { line, character } = ast.getLineAndCharacterOfPosition(node.getStart(ast));
        findings.push(`${path.relative(frontend, file)}:${line + 1}:${character + 1} ${node.text}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
  }
  return findings;
}

async function main() {
  if (!['generate', 'lint', 'check'].includes(mode)) throw new Error('사용법: node scripts/design-system.mjs generate|lint|check');
  const source = await readFile(sourcePath, 'utf8');
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)?.[1];
  if (!header || !/^version:\s*['"]?alpha['"]?\s*$/m.test(header)) {
    throw new Error('DESIGN.md는 version: alpha를 포함한 YAML frontmatter로 시작해야 합니다.');
  }
  const report = lint(source);
  const errors = report.findings.filter(finding => finding.severity === 'error');
  if (mode === 'lint') {
    for (const finding of report.findings) {
      console.log(`[${finding.severity}] ${finding.path ?? finding.rule ?? 'document'}: ${finding.message}`);
    }
  }
  if (errors.length) throw new Error(errors.map(finding => `${finding.path ?? 'document'}: ${finding.message}`).join('\n'));
  // Validate the RN subset even during lint so unsupported units cannot slip through.
  const generated = render(report, source);
  if (mode === 'generate') {
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, generated, 'utf8');
    console.log('생성: src/theme/tokens.generated.ts (앱 테스트·빌드는 실행하지 않음)');
  } else if (mode === 'check') {
    const existing = await readFile(outputPath, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    const failures = [];
    if (existing !== generated) failures.push('문서와 생성 파일이 다릅니다. npm run design:generate를 실행하세요.');
    const inlineColors = await findInlineColors();
    if (inlineColors.length) failures.push(`공통 토큰으로 옮겨야 하는 색상:\n${inlineColors.join('\n')}`);
    if (failures.length) throw new Error(failures.join('\n\n'));
    console.log('DESIGN.md ↔ 생성 토큰 일치, 앱 소스의 직접 색상 입력 없음.');
  } else {
    console.log(`문서 오류 ${report.summary.errors}, 경고 ${report.summary.warnings}. 경고는 위 내용을 검토하세요.`);
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
