// 코드 색 강조와 들여쓰기 세로줄. 색 배치는 IntelliJ 를 따른다
const WORDS = {
  code: 'abstract as assert async await boolean break byte case catch char class const continue def default delete do double else enum export extends false final finally float for from fun function go if implements import in instanceof int interface is let long new null of package private protected public return short static super switch synchronized this throw throws transient true try type typeof undefined val var void volatile when while with yield record',
  sql: 'add all alter and as asc between by case cast coalesce column commit concat constraint count create cross database date decimal default delete desc distinct drop else end exists foreign from full function group having if ifnull in index inner insert integer into is join key left like limit max merge min not now null nvl on or order outer primary procedure references replace right rollback rownum select set substr sum table then to_char to_date trigger truncate union unique update values varchar varchar2 view when where with',
  python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self',
  shell: 'echo if then else elif fi for do done while case esac function return export local set true false null yes no on off',
};
const string = `"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'`;
const number = '\\b(?:0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?[fLd]?)\\b';
const words = (list) => `\\b(?:${list.split(' ').join('|')})\\b`;

// 클래스 이름: c 주석, d 문서 주석, s 문자열, k 키워드, n 숫자, f 메서드, p 필드, u 상수, i static 호출, g 전역 객체, m 어노테이션, t 태그, a 속성
function rulesFor(name, text) {
  const ext = name.toLowerCase().split('.').pop();
  const slash = '//[^\\n]*|/\\*[\\s\\S]*?\\*/';
  const xml = [['c', '<!--[\\s\\S]*?-->'], ['t', '</?[A-Za-z][\\w.:-]*|/?>'], ['a', '\\b[A-Za-z_:@][\\w.:-]*(?==["\'])']];
  if (['xml', 'html', 'htm', 'jsp', 'svg'].includes(ext)) {
    // MyBatis 매퍼와 JSP 는 안에 SQL·스크립트가 섞여 있다
    const extra = /<mapper\b/.test(text) ? [['k', words(WORDS.sql)], ['p', '[#$]\\{[^}\\n]*\\}']] : ext === 'jsp' || ext.startsWith('htm') ? [['c', slash], ['k', words(WORDS.code)]] : [];
    return { flags: /<mapper\b/.test(text) ? 'gi' : 'g', rules: [...xml, ['s', string], ...extra, ['n', number]] };
  }
  if (ext === 'sql') return { flags: 'gi', rules: [['c', '--[^\\n]*|/\\*[\\s\\S]*?\\*/'], ['s', string], ['k', words(WORDS.sql)], ['n', number]] };
  if (ext === 'py') return { flags: 'g', rules: [['c', '#[^\\n]*'], ['s', '"""[\\s\\S]*?"""|' + string], ['m', '@\\w+'], ['k', words(WORDS.python)], ['n', number], ['f', '\\b[A-Za-z_]\\w*(?=\\()']] };
  if (['yml', 'yaml', 'properties', 'sh', 'conf', 'ini', 'toml', 'env', 'gitignore'].includes(ext)) return { flags: 'gm', rules: [['c', '^\\s*#[^\\n]*|\\s#[^\\n]*'], ['s', string], ['k', '^\\s*[\\w.-]+(?=\\s*[:=])'], ['k', words(WORDS.shell)], ['n', number]] };
  if (['cmd', 'bat', 'ps1'].includes(ext)) return { flags: 'gmi', rules: [['c', '^\\s*(?:rem\\b|::|#)[^\\n]*'], ['s', string], ['p', '%\\w+%|\\$\\w+'], ['k', words(WORDS.shell + ' goto call exit')], ['n', number]] };
  if (ext === 'md') return { flags: 'gm', rules: [['k', '^#{1,6} [^\\n]*'], ['s', '```[\\s\\S]*?```|`[^`\\n]+`'], ['t', '\\*\\*[^*\\n]+\\*\\*']] };
  if (ext === 'json') return { flags: 'g', rules: [['p', '"(?:\\\\.|[^"\\\\\\n])*"(?=\\s*:)'], ['s', string], ['k', words('true false null')], ['n', number]] };
  if (['css', 'scss', 'less'].includes(ext)) return { flags: 'gm', rules: [
    ['c', '/\\*[\\s\\S]*?\\*/'],
    ['o', '(?<![:\\w/(])//[^\\n]*'],
    ['s', string],
    ['f', '(?<=url\\()[^)\'"\\n]+'],
    ['k', '@[\\w-]+'],
    ['b', '!important'],
    // 선택자: 줄 앞부터 { 까지 (쉼표로 이어지는 줄 포함)
    ['t', '(?<=(?:^|[{};])[ \\t]*)(?![ \\t@$/}])(?:(?!: )[^{};\\n])+?(?=[ \\t]*(?:\\{|,[ \\t]*$))'],
    ['a', '(?<=(?:^|[{;])[ \\t]*)[\\w-]+(?=[ \\t]*:)'],
    ['p', '\\$[\\w-]+|--[\\w-]+'],
    ['f', '#[0-9a-fA-F]{3,8}\\b'],
    ['n', '(?<![\\w-])-?(?:\\d*\\.)?\\d+(?:px|r?em|%|v[hw]|ms|s|deg|fr|pt|ch)?(?![\\w-])'],
    ['s', '(?<=:[^;{}]*)(?<![\\w-])[a-zA-Z][\\w-]*(?![\\w-]*\\()'], // 값으로 쓰는 낱말
  ] };
  if (!['js', 'mjs', 'cjs', 'ts', 'jsx', 'tsx', 'java', 'kt', 'c', 'h', 'cpp', 'cs', 'go', 'gradle', 'vue'].includes(ext)) return null;

  const head = [['d', '/\\*\\*[\\s\\S]*?\\*/'], ['c', slash], ['s', string + '|`(?:\\\\.|[^`\\\\])*`'], ['m', '@[\\w-]+']];
  const keyword = ['k', `(?<!\\.)(?:${words(WORDS.code + ' this super switch')})`];
  let code;
  if (['java', 'kt'].includes(ext)) {
    // 필드는 선언한 줄에서 이름을 모아 칠한다
    const fields = [...new Set([...text.matchAll(/^[ \t]*(?:@\w+[ \t]+)?(?:private|protected|public)[ \t]+(?:static[ \t]+|final[ \t]+)*[\w<>[\], ?.]+[ \t]+([a-z]\w*)[ \t]*[;=]/gm)].map((m) => m[1]))];
    code = [...head,
      ['u', '\\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\\b'],
      ['i', '(?<=\\b[A-Z][a-z]\\w*\\.)[a-z]\\w*(?=\\s*\\()'],
      keyword,
      ['f', '(?<=\\b(?:public|private|protected|static|final)\\s[\\w<>[\\]?,. ]*\\s)[a-zA-Z_]\\w*(?=\\s*\\()'],
      ...(fields.length ? [['p', `\\b(?:${fields.join('|')})\\b(?!\\s*\\()`]] : []),
      ['n', number]];
  } else {
    code = [...head, keyword,
      ['g', '\\b(?:Promise|console|Math|JSON|Object|Array|document|window)\\b'],
      ['f', '\\b[A-Za-z_$][\\w$]*(?=\\s*\\()'],
      ['p', '(?<=\\.)[A-Za-z_$][\\w$]*|(?<=[{,]\\s*)[A-Za-z_$][\\w$]*(?=\\s*:)'],
      ['n', number]];
  }
  return { flags: 'gm', rules: ext === 'vue' ? [...xml, ...code] : code };
}

// 줄마다 [글자, 종류] 조각으로 나눈다
function tokenLines(name, text) {
  const lines = [[]];
  const push = (piece, kind) => piece.split('\n').forEach((part, i) => {
    if (i) lines.push([]);
    if (part) lines.at(-1).push([part, kind]);
  });
  const paint = (lang, part) => {
    let last = 0;
    if (lang) {
      const pattern = new RegExp(lang.rules.map(([, source]) => '(' + source + ')').join('|'), lang.flags);
      for (const m of part.matchAll(pattern)) {
        if (!m[0]) continue;
        const group = m.findIndex((v, i) => i && v !== undefined);
        push(part.slice(last, m.index));
        push(m[0], lang.rules[group - 1][0]);
        last = m.index + m[0].length;
      }
    }
    push(part.slice(last));
  };
  const small = text.length <= 1100000;
  // .vue 의 <style> 안은 SCSS 규칙으로 칠한다
  const parts = /\.vue$/i.test(name) ? text.split(/(?<=<style[^>]*>)([\s\S]*?)(?=<\/style>)/) : [text];
  parts.forEach((part, i) => paint(small && rulesFor(i % 2 ? 'style.scss' : name, part), part));
  return lines;
}

// 들여쓰기 한 단계의 폭
function indentUnit(text) {
  let min = 8;
  for (const m of text.matchAll(/^[ \t]+(?=[^ \t\n*])/gm)) min = Math.min(min, m[0].replace(/\t/g, '    ').length);
  return min >= 4 && min < 8 ? 4 : 2;
}

// 한 줄의 조각을 화면 노드로. 줄 앞 공백은 세로줄을 그리는 칸으로 감싼다
function lineNodes(parts, unit) {
  const nodes = [];
  const space = parts[0]?.[0].match(/^[ \t]+/)?.[0];
  if (space) {
    const guide = el('span', 'ig', space);
    guide.style.setProperty('--unit', unit + 'ch');
    nodes.push(guide);
    parts = [[parts[0][0].slice(space.length), parts[0][1]], ...parts.slice(1)];
  }
  for (const [piece, kind] of parts) if (piece) nodes.push(kind ? el('span', 'tk-' + kind, piece) : piece);
  return nodes;
}

function codeLines(name, text) {
  const unit = indentUnit(text);
  return tokenLines(name, text).map((parts) => lineNodes(parts, unit));
}

function highlight(name, text) {
  const out = document.createDocumentFragment();
  codeLines(name, text).forEach((nodes, i) => out.append(...(i ? ['\n'] : []), ...nodes));
  return out;
}
