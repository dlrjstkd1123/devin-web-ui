# -*- coding: utf-8 -*-
"""용어정의서(xlsx) 복사본의 '용어'·'단어' 시트 끝에 행을 파란 글씨로 채우고, '개정이력' 에 한 줄을 남긴다.

openpyxl 로 다시 저장하면 도형·인쇄 설정 같은 것이 사라질 수 있어, 시트 XML 의 해당 행만 고쳐 쓴다.
원본 파일은 건드리지 않는다.
"""
import csv
import datetime
import io
import re
import zipfile
from xml.sax.saxutils import escape

import openpyxl

TERM_HEADS = {'no': ['번호', 'NO'], 'round': ['제정차수'], 'name': ['공통표준용어명', '표준용어명', '용어명'],
              'abbr': ['공통표준용어영문약어명', '영문약어명', '영문약어'], 'lower': ['공통표준용어영문소문자']}
WORD_HEADS = {'no': ['NO', '번호'], 'round': ['제정차수'], 'name': ['공통표준단어명', '표준단어명', '단어명'],
              'abbr': ['공통표준단어영문약어명', '영문약어명', '영문약어'], 'english': ['공통표준단어영문명', '영문명'],
              'desc': ['공통표준단어설명', '단어설명', '설명'], 'form': ['형식단어여부'],
              'domain': ['공통표준도메인분류명'], 'synonym': ['이음동의어목록', '이음동의어'], 'banned': ['금칙어목록', '금칙어']}
HISTORY_HEADS = {'no': ['순서', '번호', 'NO'], 'date': ['날짜', '일자', '개정일자'], 'reason': ['변경사유1', '변경사유'],
                 'text': ['변경내용2', '변경내용'], 'author': ['작성자']}
BLUE = 'FF0000FF'  # 새로 넣은 줄의 글자색
# 단어 시트의 칸 ← 공공 표준단어 CSV 의 열
FROM_GOV = {'name': '공통표준단어명', 'abbr': '공통표준단어영문약어명', 'english': '공통표준단어 영문명', 'desc': '공통표준단어 설명',
            'form': '형식단어여부', 'domain': '공통표준도메인분류명', 'synonym': '이음동의어 목록', 'banned': '금칙어 목록'}


def norm(value):
    return re.sub(r'\s+', '', str(value or '')).lower()


def letter(index):
    out = ''
    while index:
        index, rest = divmod(index - 1, 26)
        out = chr(65 + rest) + out
    return out


def column_number(letters):
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n


def read_sheet(workbook, kind, heads):
    """제목 줄에 이름·약어 칸이 있는 시트를 찾아 칸 위치와 지금까지의 내용을 읽는다."""
    wanted = [ws for ws in workbook.worksheets if kind in ws.title] + list(workbook.worksheets)
    for ws in wanted:
        rows = ws.iter_rows(values_only=True)
        for header_at, row in enumerate(rows, 1):
            if header_at > 15:
                break
            named = {norm(v): i + 1 for i, v in enumerate(row) if v}
            cols = {}
            for key, names in heads.items():
                found = next((named[norm(n)] for n in names if norm(n) in named), None)
                if found:
                    cols[key] = found
            if 'name' not in cols or 'abbr' not in cols or kind not in ws.title:
                continue
            names, abbrs, last, number, round_no = {}, {}, header_at, 0, 0
            for at, line in enumerate(rows, header_at + 1):
                value = lambda key: line[cols[key] - 1] if key in cols and cols[key] <= len(line) else None
                if value('name') in (None, ''):
                    continue
                last = at
                names[norm(value('name'))] = value('abbr')
                abbrs.setdefault(norm(value('abbr')), str(value('name')))
                if str(value('no') or '').isdigit():
                    number = max(number, int(str(value('no'))))
                found = re.match(r'^\s*(\d+)\s*차', str(value('round') or ''))
                if found:
                    round_no = max(round_no, int(found.group(1)))
            return {'title': ws.title, 'cols': cols, 'names': names, 'abbrs': abbrs, 'last': last, 'number': number, 'round': round_no}
    raise ValueError(f"용어정의서에서 '{kind}' 시트의 제목 줄(이름·영문약어)을 찾지 못했습니다.")


def sheet_path(archive, title):
    book = archive.read('xl/workbook.xml').decode('utf-8')
    rels = archive.read('xl/_rels/workbook.xml.rels').decode('utf-8')
    for tag in re.findall(r'<sheet\b[^>]*/>', book):
        name = re.search(r'\bname="([^"]*)"', tag).group(1)
        if name.replace('&amp;', '&') != title:
            continue
        rid = re.search(r'\br:id="([^"]*)"', tag).group(1)
        for rel in re.findall(r'<Relationship\b[^>]*/>', rels):
            if re.search(rf'\bId="{rid}"', rel):
                target = re.search(r'\bTarget="([^"]*)"', rel).group(1)
                return target.lstrip('/') if target.startswith('/') else 'xl/' + target
    raise ValueError(f'시트를 찾지 못했습니다: {title}')


ROW = r'<row\b[^>]*?\br="{}"[^>]*?(?:/>|>.*?</row>)'
CELL = re.compile(r'<c\b[^>]*?\br="([A-Z]+)\d+"[^>]*?(?:/>|>.*?</c>)', re.S)


def cell_xml(ref, style, value):
    s = f' s="{style}"' if style is not None else ''
    if isinstance(value, int):
        return f'<c r="{ref}"{s}><v>{value}</v></c>'
    return f'<c r="{ref}"{s} t="inlineStr"><is><t xml:space="preserve">{escape(str(value))}</t></is></c>'


def styles_of(xml, row):
    """본보기 행의 칸마다 서식 번호."""
    found = re.search(ROW.format(row), xml, re.S)
    out = {}
    for m in CELL.finditer(found.group(0) if found else ''):
        style = re.search(r'\bs="(\d+)"', m.group(0).split('>')[0])
        if style:
            out[m.group(1)] = style.group(1)
    return out


class Blue:
    """styles.xml 에 '원래 서식 그대로 + 파란 글씨' 를 만들어 그 서식 번호를 돌려준다."""

    def __init__(self, xml):
        self.xml, self.made = xml, {}

    def _list(self, tag, item):
        block = re.search(rf'(<{tag}\b[^>]*>)(.*?)</{tag}>', self.xml, re.S)
        return block, re.findall(rf'<{item}\b[^>]*/>|<{item}\b[^>]*>.*?</{item}>', block.group(2), re.S)

    def _push(self, tag, item, new):
        block, items = self._list(tag, item)
        head = re.sub(r'\bcount="\d+"', f'count="{len(items) + 1}"', block.group(1))
        self.xml = self.xml[:block.start()] + head + block.group(2) + new + f'</{tag}>' + self.xml[block.end():]
        return len(items)

    def style(self, base):
        if base not in self.made:
            xf = self._list('cellXfs', 'xf')[1][base]
            used = re.search(r'\bfontId="(\d+)"', xf)
            font = re.sub(r'<color\b[^>]*/>', '', self._list('fonts', 'font')[1][int(used.group(1)) if used else 0])
            color = f'<color rgb="{BLUE}"/>'
            font = f'{font[:-2]}>{color}</font>' if re.fullmatch(r'<font\b[^>]*/>', font) else font.replace('</font>', color + '</font>')
            number = self._push('fonts', 'font', font)
            xf = re.sub(r'\bfontId="\d+"', f'fontId="{number}"', xf) if used else xf.replace('<xf', f'<xf fontId="{number}"', 1)
            xf = re.sub(r'\bapplyFont="[^"]*"', 'applyFont="1"', xf) if 'applyFont=' in xf else xf.replace('<xf', '<xf applyFont="1"', 1)
            self.made[base] = self._push('cellXfs', 'xf', xf)
        return self.made[base]

    def cell(self, text):
        head = re.match(r'<c\b[^>]*?(?=/?>)', text).group(0)
        found = re.search(r'\ss="(\d+)"', head)
        new = f' s="{self.style(int(found.group(1)) if found else 0)}"'
        painted = head[:found.start()] + new + head[found.end():] if found else head + new
        return painted + text[len(head):]


def read_history(workbook):
    """'개정이력' 시트에서 다음에 적을 줄과 순서 번호를 읽는다."""
    for ws in workbook.worksheets:
        if '개정이력' not in re.sub(r'\s+', '', ws.title):
            continue
        rows = list(ws.iter_rows(values_only=True))
        for header_at, row in enumerate(rows[:15], 1):
            named = {norm(v): i for i, v in enumerate(row) if v}
            cols = {key: next((named[norm(n)] for n in names if norm(n) in named), None) for key, names in HISTORY_HEADS.items()}
            if cols['date'] is None or cols['author'] is None:
                continue
            value = lambda line, key: line[cols[key]] if cols[key] is not None and cols[key] < len(line) else None
            last, number = header_at, 0
            for at, line in enumerate(rows[header_at:], header_at + 1):
                if value(line, 'date') in (None, ''):
                    continue
                last = at
                found = value(line, 'no')
                number = int(found) if isinstance(found, (int, float)) else number + 1
            following = rows[last] if last < len(rows) else ()
            return {'title': ws.title, 'cols': {k: v + 1 for k, v in cols.items() if v is not None}, 'last': last, 'number': number,
                    'full': any(isinstance(v, str) and v.strip() for v in following)}  # 바로 아래가 주석이면 빈 줄이 없는 것
    return None


def put_row(xml, row, values, formula_col, formula, styles, blue=None):
    """row 행의 values(칸 글자 → 값)를 채운다. 이미 있는 다른 칸은 그대로 둔다. blue 를 주면 그 줄을 파란 글씨로."""
    found = re.search(ROW.format(row), xml, re.S)
    cells, opening = {}, f'<row r="{row}">'
    if found:
        text = found.group(0)
        opening = re.match(r'<row\b[^>]*?/?>', text).group(0).replace('/>', '>')
        opening = re.sub(r'\s+spans="[^"]*"', '', opening)
        cells = {m.group(1): m.group(0) for m in CELL.finditer(text)}
    for col, value in values.items():
        cells[col] = cell_xml(f'{col}{row}', styles.get(col), value)
    if formula_col:
        old = cells.get(formula_col, '')
        if '<f' in old:  # 있던 수식은 그대로, 예전에 계산해 둔 값만 버린다
            cells[formula_col] = re.sub(r'<v>.*?</v>|<v\s*/>', '', old, flags=re.S).replace(' t="str"', '')
        else:
            s = f' s="{styles[formula_col]}"' if formula_col in styles else ''
            cells[formula_col] = f'<c r="{formula_col}{row}"{s}><f>{formula}</f></c>'
    if blue:
        for col, style in styles.items():  # 새 줄은 빈칸까지 윗줄과 같은 테두리·서식으로
            text = cells.get(col) or f'<c r="{col}{row}"/>'
            head = re.match(r'<c\b[^>]*?(?=/?>)', text).group(0)
            cells[col] = re.sub(r'\ss="\d+"', '', head) + f' s="{style}"' + text[len(head):]
        cells = {col: blue.cell(text) for col, text in cells.items()}
    new = opening + ''.join(cells[c] for c in sorted(cells, key=column_number)) + '</row>'
    if found:
        return xml[:found.start()] + new + xml[found.end():]
    # 없는 행은 순서에 맞게 끼워 넣는다
    for m in re.finditer(r'<row\b[^>]*?\br="(\d+)"', xml):
        if int(m.group(1)) > row:
            return xml[:m.start()] + new + xml[m.start():]
    if '</sheetData>' in xml:
        return xml.replace('</sheetData>', new + '</sheetData>', 1)
    return xml.replace('<sheetData/>', f'<sheetData>{new}</sheetData>', 1)


def widen(xml, last):
    """시트가 쓰는 범위 표시를 마지막 행까지 늘린다."""
    return re.sub(r'(<dimension ref="[A-Z]+\d+:[A-Z]+)(\d+)"', lambda m: f'{m.group(1)}{max(int(m.group(2)), last)}"', xml, count=1)


def gov_rows(path):
    """공공 표준단어 CSV → {정규화한 단어(이음동의어 포함): 원래 행}."""
    if not path:
        return {}
    raw = open(path, 'rb').read()
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('cp949', errors='replace')
    rows, synonyms = {}, {}
    for row in csv.DictReader(io.StringIO(text)):
        if not (row.get('공통표준단어명') or '').strip() or not (row.get('공통표준단어영문약어명') or '').strip():
            continue
        rows[norm(row['공통표준단어명'])] = row
        for word in re.split(r'[,;/]', row.get('이음동의어 목록') or ''):
            if word.strip():
                synonyms.setdefault(norm(word), row)
    for key, row in synonyms.items():
        rows.setdefault(key, row)
    return rows


def split(word, known, gov):
    """빠진 낱말을 ERD 만들 때처럼 찾는다: 공공 표준에 통째로 있으면 그것, 아니면 긴 것부터 잘라 (지도교수 → 지도+교수)."""
    s = norm(word)
    if s in gov:
        return [s]
    pieces, i = [], 0
    while i < len(s):
        size = next((n for n in range(min(10, len(s) - i), 1, -1) if s[i:i + n] in known or s[i:i + n] in gov), 0)
        if not size:
            return None
        pieces.append(s[i:i + size])
        i += size
    return pieces


def append(source, out, items, missing_of, known, gov_path, round_name='', author='', date=''):
    """items: [{'name': 용어, 'abbr': 영문약어, 'table': 테이블 이름인지}], missing_of(name): 용어정의서 단어에 없는 낱말들, known: 용어정의서의 {낱말: 약어}."""
    book = openpyxl.load_workbook(source, read_only=True, data_only=True)
    try:
        terms = read_sheet(book, '용어', TERM_HEADS)
        words = read_sheet(book, '단어', WORD_HEADS)
        history = read_history(book)
    finally:
        book.close()
    round_name = str(round_name or '').strip()[:20] or f"{max(terms['round'], words['round']) or 1}차"
    if round_name.isdigit():
        round_name += '차'
    gov = gov_rows(gov_path)
    report = {'terms': [], 'words': [], 'exists': [], 'unknown': [], 'sameAbbr': [], 'temp': [], 'round': round_name}
    new_terms, new_words, seen = [], {}, set()
    for item in items:
        name, abbr = str(item.get('name', '')).strip(), str(item.get('abbr', '')).strip().upper()
        table = bool(item.get('table'))
        if not name or not abbr or (table, norm(name)) in seen:
            continue
        seen.add((table, norm(name)))
        if re.search(r'(^|_)NEW_\d+(_|$)', abbr):  # 약어를 못 정해 붙인 임시값은 넣지 않는다
            report['temp'].append(name)
            continue
        if table:
            pass  # 테이블 이름은 용어가 아니라서, 빠진 단어만 단어 시트에 넣는다
        elif norm(name) in terms['names']:
            report['exists'].append(name)
        else:
            if norm(abbr) in terms['abbrs']:
                report['sameAbbr'].append(f"{name} = {abbr} ('{terms['abbrs'][norm(abbr)]}' 과 같은 약어)")
            terms['abbrs'][norm(abbr)] = name
            new_terms.append((name, abbr))
        for word in missing_of(name):
            pieces = split(word, known, gov)
            shorts = [known.get(p) or gov[p]['공통표준단어영문약어명'].strip() for p in pieces or []]
            # 화면에서 약어를 바꿨다면 공공 약어를 단어로 넣지 않는다
            if not pieces or f"_{'_'.join(shorts).lower()}_" not in f'_{abbr.lower()}_':
                if word not in report['unknown']:
                    report['unknown'].append(word)
                continue
            for piece in pieces:
                row = None if piece in known else gov[piece]
                if row and norm(row['공통표준단어명']) not in words['names']:
                    new_words[norm(row['공통표준단어명'])] = row

    added = {norm(row['공통표준단어명']) for row in new_words.values()}
    report['unknown'] = [w for w in report['unknown'] if norm(w) not in added]
    archive = zipfile.ZipFile(source)
    changed = {}
    blue = Blue(archive.read('xl/styles.xml').decode('utf-8'))
    for sheet, rows in ((terms, new_terms), (words, list(new_words.values()))):
        if not rows:
            continue
        path = sheet_path(archive, sheet['title'])
        xml = changed.get(path) or archive.read(path).decode('utf-8')
        cols = {key: letter(index) for key, index in sheet['cols'].items()}
        styles = styles_of(xml, sheet['last'])
        for offset, data in enumerate(rows, 1):
            at = sheet['last'] + offset
            values = {}
            if 'no' in cols:
                values[cols['no']] = sheet['number'] + offset
            if 'round' in cols:
                values[cols['round']] = round_name
            if sheet is terms:
                values[cols['name']], values[cols['abbr']] = data
                report['terms'].append({'row': at, 'name': data[0], 'abbr': data[1]})
                lower = cols.get('lower')
                xml = put_row(xml, at, values, lower, f"LOWER({cols['abbr']}{at})", styles, blue)
            else:
                for key, source_key in FROM_GOV.items():
                    text = (data.get(source_key) or '').strip()
                    if key in cols and text:
                        values[cols[key]] = text
                report['words'].append({'row': at, 'name': data['공통표준단어명'].strip(), 'abbr': data['공통표준단어영문약어명'].strip()})
                xml = put_row(xml, at, values, None, '', styles, blue)
        changed[path] = widen(xml, sheet['last'] + len(rows))

    if changed:
        changed['xl/styles.xml'] = blue.xml
        if not history:
            report['historyError'] = '개정이력 시트를 찾지 못했습니다.'
        elif history['full']:
            report['historyError'] = '개정이력에 빈 줄이 없습니다.'
        else:
            day = datetime.date.fromisoformat(date) if date else datetime.date.today()
            at, number = history['last'] + 1, history['number'] + 1
            entry = {'no': number, 'date': (day - datetime.date(1899, 12, 30)).days, 'reason': '추가',
                     'text': f'제정차수 {round_name} 추가', 'author': str(author or '').strip()[:30]}
            path = sheet_path(archive, history['title'])
            xml = archive.read(path).decode('utf-8')
            values = {letter(column): entry[key] for key, column in history['cols'].items()}
            styles = {**styles_of(xml, history['last']), **styles_of(xml, at)}  # 미리 서식이 잡힌 빈 줄은 그 서식 그대로
            changed[path] = widen(put_row(xml, at, values, None, '', styles), at)
            report['history'] = dict(entry, row=at, date=day.isoformat())
    if changed:  # 새로 넣은 수식(소문자·표지의 개정번호)을 엑셀이 열 때 계산하게 한다
        workbook_xml = archive.read('xl/workbook.xml').decode('utf-8')
        if 'fullCalcOnLoad' not in workbook_xml:
            workbook_xml = re.sub(r'<calcPr\b', '<calcPr fullCalcOnLoad="1"', workbook_xml, count=1)
        changed['xl/workbook.xml'] = workbook_xml
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as target:
        for info in archive.infolist():
            data = changed[info.filename].encode('utf-8') if info.filename in changed else archive.read(info.filename)
            target.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
    archive.close()
    return report
