# -*- coding: utf-8 -*-
"""ERD 화면이 erwin-erd-generator 스킬의 스크립트를 불러 쓰는 보조 도구.

사용: python erd.py <스킬 폴더> <check|resolve|newwords>   (입력은 stdin JSON, 출력은 JSON 한 줄)
"""
import csv
import io
import json
import os
import re
import sys

skill = sys.argv[1]
sys.path.insert(0, os.path.join(skill, 'scripts'))
sys.stdin.reconfigure(encoding='utf-8')
sys.stdout.reconfigure(encoding='utf-8')

# 스킬이 아는 열 이름에 '공통표준용어명' 같은 긴 이름을 더한다
import std_terms as _st
_st.TERM_NAME_HEADERS += ['공통표준용어명', '표준용어명(한글)', '용어한글명']
_st.TERM_ABBR_HEADERS += ['공통표준용어영문약어명', '공통표준용어영문약어', '표준용어영문약어명']
_st.WORD_NAME_HEADERS += ['공통표준단어명', '표준단어(한글)', '단어한글명']
_st.WORD_ABBR_HEADERS += ['공통표준단어영문약어명', '공통표준단어영문약어', '표준단어영문약어명']
_st.DTYPE_HEADERS += ['공통표준도메인명', '도메인명', '데이터타입(길이)']

if not hasattr(_st, 'SYNONYM_HEADERS'):
    # 옛 스킬(이음동의어 열을 읽지 못함): 표준단어 시트의 '이음동의어 목록'(예: 명 = nm, 이음동의어 이름·명칭)을 같은 약어로 더한다
    _orig_load_terms = _st.load_terms

    def _load_terms(path, kind='term'):
        result = _orig_load_terms(path, kind)
        if kind != 'word':
            return result
        import openpyxl
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        try:
            for ws in wb.worksheets:
                cols = {}
                for row in ws.iter_rows(min_row=1, max_row=15, values_only=True):
                    named = {_st._norm(v): i for i, v in enumerate(row) if v}
                    name = next((named[_st._norm(h)] for h in _st.WORD_NAME_HEADERS if _st._norm(h) in named), None)
                    syn = next((named[_st._norm(h)] for h in ('이음동의어 목록', '이음동의어', '유의어', '동의어') if _st._norm(h) in named), None)
                    if name is not None and syn is not None:
                        cols = {'name': name, 'syn': syn}
                        break
                if not cols:
                    continue
                for row in ws.iter_rows(min_row=1, values_only=True):
                    if len(row) <= max(cols.values()) or not row[cols['name']] or not row[cols['syn']]:
                        continue
                    base = result.get(_st._norm(row[cols['name']]))
                    if base:
                        for word in re.split(r'[,;/\n]', str(row[cols['syn']])):
                            if word.strip():
                                result.setdefault(_st._norm(word), dict(base, name=word.strip()))
        finally:
            wb.close()
        return result

    _st.load_terms = _load_terms

TYPES = {'varchar': 'varchar', 'varchar2': 'varchar', 'char': 'char', 'int': 'int', 'integer': 'int',
         'bigint': 'bigint', 'number': 'numeric', 'numeric': 'numeric', 'decimal': 'decimal',
         'date': 'date', 'datetime': 'datetime', 'timestamp': 'timestamp', 'text': 'text', 'clob': 'clob'}


def dtype_of(rec):
    """용어정의서의 타입 칸이 우리가 아는 타입일 때만 쓴다."""
    m = re.match(r'^\s*([A-Za-z0-9]+)\s*(?:\(([^)]*)\))?\s*$', rec.get('dtype', ''))
    base = TYPES.get(m.group(1).lower()) if m else None
    if not base:
        return ''
    size = m.group(2) or str(rec.get('length', '')).strip()
    sized = base in ('varchar', 'char', 'numeric', 'decimal') and re.match(r'^\d+(,\d+)?$', size)
    return f'{base}({size})' if sized else base


def check():
    import erdgen
    try:
        import openpyxl  # noqa: F401
        excel = True
    except ImportError:
        excel = False
    return {'openpyxl': excel, 'erwin': erdgen.find_erwin_exe()}


GENERIC = ['일련번호', '명', '코드', '여부', '일시', '일자', '내용', '제목', '순번', '번호', '수', '금액', '구분', '상태', '비고', '설명', '사용자', '파일', '경로', '크기', '순서', '비밀번호', '이메일', '전화번호']


def load(data):
    """용어·단어를 읽고, 단어 사전에 없는 단어는 기존 용어에서 뽑아 채운다."""
    import collections
    import std_terms
    terms = std_terms.load_terms(data['terms'], 'term') if data.get('terms') else {}
    words = std_terms.load_terms(data.get('words') or data['terms'], 'word') if data.get('words') or data.get('terms') else {}
    # '사용자 이름 = user_nm' 처럼 띄어쓰기 수와 약어 조각 수가 같으면 단어별 약어를 배운다
    votes = {}
    for rec in terms.values():
        names, parts = rec['name'].split(), rec['abbr'].split('_')
        if len(names) > 1 and len(names) == len(parts):
            for name, part in zip(names, parts):
                votes.setdefault(std_terms._norm(name), collections.Counter())[part] += 1
    derived = 0
    for key, counter in votes.items():
        if key not in words and key not in terms:
            words[key] = {'name': key, 'abbr': counter.most_common(1)[0][0], 'dtype': '', 'length': ''}
            derived += 1
    return std_terms, terms, words, derived


def load_gov(path):
    """행정안전부 공통표준단어 CSV → {정규화한 단어: 기록}. 이음동의어도 표준 단어의 약어로 연결한다."""
    if not path:
        return {}, 0
    import std_terms
    raw = open(path, 'rb').read()
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('cp949', errors='replace')
    gov, synonyms = {}, {}
    for row in csv.DictReader(io.StringIO(text)):
        name = (row.get('공통표준단어명') or '').strip()
        abbr = (row.get('공통표준단어영문약어명') or '').strip().lower()
        if not name or not abbr:
            continue
        gov[std_terms._norm(name)] = {'name': name, 'abbr': abbr, 'dtype': '', 'length': ''}
        for word in re.split(r'[,;/]', row.get('이음동의어 목록') or ''):
            if word.strip():
                synonyms.setdefault(std_terms._norm(word), {'name': word.strip(), 'abbr': abbr, 'dtype': '', 'length': ''})
    count = len(gov)
    for key, rec in synonyms.items():
        gov.setdefault(key, rec)
    return gov, count


def tables(data):
    """기준 ERD 의 테이블·컬럼 목록과, 대부분의 테이블에 들어 있는 공통 컬럼(PK 접두·감사컬럼)."""
    import collections
    from erwin_doc import E, ErwinDoc, prop_text
    # ERwin 에서 'XML Standard Files' 로 저장한 파일만 읽는다 (스킬이 아는 형식)
    with open(data['xml'], 'rb') as f:
        head = f.read(3000).decode('utf-8', errors='replace')
    if '<ERwin' not in head or 'Format="ERwin"' not in head:
        raise ValueError("스킬이 아는 ERwin XML 형식이 아닙니다. ERwin 에서 '다른 이름으로 저장' → 'XML Standard Files (*.xml)' 로 저장한 파일을 올려 주세요.")
    doc = ErwinDoc(data['xml'])
    out = []
    for physical, ent in doc.entities.items():
        pk_ids = {a.get('id') for a in doc.pk_attributes(ent)}
        group = ent.find(f'{E}Attribute_Groups')
        columns = []
        for a in (group if group is not None else []):
            p = a.find(f'{E}AttributeProps')
            name = prop_text(p, 'Physical_Name') or ''
            columns.append({'name': prop_text(p, 'Name') or name, 'physical': name,
                            'type': (prop_text(p, 'Physical_Data_Type') or '').lower(),
                            'pk': a.get('id') in pk_ids, 'fk': bool(prop_text(p, 'Parent_Attribute_Ref')),
                            'nn': prop_text(p, 'Null_Option_Type') == '1'})
        out.append({'name': doc.entity_logical_name(ent) or physical, 'physical': physical, 'columns': columns})
    return {'tables': out, 'profile': profile(out), 'dbms': guess_dbms(out)}


def guess_dbms(tables):
    """컬럼 타입 이름으로 어느 DBMS 방식의 ERD 인지 짐작한다 (VARCHAR2·NUMBER 면 Oracle 방식)."""
    kinds = [c['type'].split('(')[0] for t in tables for c in t['columns'] if c['type']]
    if not kinds:
        return None
    oracle = sum(1 for k in kinds if k in ('varchar2', 'number', 'clob', 'nvarchar2'))
    other = sum(1 for k in kinds if k in ('int', 'integer', 'bigint', 'datetime', 'mediumtext', 'longtext', 'tinyint', 'text'))
    if oracle >= len(kinds) * 0.4 and oracle > other:
        return 'oracle'
    return 'mariadb' if other else None


def profile(tables):
    """테이블의 절반 이상에 있는 첫 PK 컬럼과, 끝에 몰려 있는 공통 컬럼을 이 ERD 의 규칙으로 본다."""
    import collections
    n = len(tables)
    if n < 3:
        return None
    # 스킬이 쓰는 타입 이름으로 맞춘다 (varchar2(150) -> varchar(150))
    norm = lambda kind: dtype_of({'dtype': kind, 'length': ''}) or kind
    first, meta = collections.Counter(), {}
    for t in tables:
        for c in t['columns']:
            if c['pk']:
                first[c['physical']] += 1
                meta.setdefault(c['physical'], collections.Counter())[(c['name'], c['type'])] += 1
    prefix = None
    if first:
        physical, count = first.most_common(1)[0]
        if count >= n * 0.5:
            name, kind = meta[physical].most_common(1)[0][0]
            prefix = {'physical': physical, 'logical': name, 'dtype': norm(kind)}
    count, away, names = collections.Counter(), {}, {}
    for t in tables:
        cols = t['columns']
        for i, c in enumerate(cols):
            if c['pk'] or c['fk'] or (prefix and c['physical'] == prefix['physical']):
                continue
            count[c['physical']] += 1
            away.setdefault(c['physical'], []).append(len(cols) - 1 - i)
            names.setdefault(c['physical'], collections.Counter())[(c['name'], c['type'])] += 1
    audit = []
    for physical, c in count.items():
        mean = sum(away[physical]) / len(away[physical])
        if c >= max(3, n * 0.5) and mean <= 15:
            name, kind = names[physical].most_common(1)[0][0]
            audit.append((-mean, {'physical': physical, 'logical': name, 'dtype': norm(kind)}))
    audit.sort(key=lambda x: x[0])
    names = {a['physical'] for _, a in audit}
    # 순서는 테이블에서 가장 많이 쓰인 배열을 따른다 (일부 컬럼이 빠진 테이블이 있어도 섞이지 않게)
    seen = collections.Counter(tuple(c['physical'] for c in t['columns'] if c['physical'] in names) for t in tables)
    best = [seq for seq, _ in seen.most_common() if len(seq) == len(names)]
    if best:
        by = {a['physical']: a for _, a in audit}
        return {'prefix': prefix, 'audit': [by[p] for p in best[0]]}
    return {'prefix': prefix, 'audit': [a for _, a in audit]}


def similar(terms, name):
    """용어정의서에서 이름이 비슷한 용어. 띄어쓰기·순서만 다르면 snap(자동으로 맞출 이름)도 알려 준다."""
    import difflib
    import std_terms
    key = std_terms._norm(name)
    tokens = sorted(name.split())
    best = []
    for k, rec in terms.items():
        if k == key:
            continue
        m = difflib.SequenceMatcher(None, key, k)
        if m.real_quick_ratio() < 0.6 or m.quick_ratio() < 0.6:
            continue
        ratio = m.ratio()
        if ratio >= 0.6 or sorted(rec['name'].split()) == tokens:
            best.append((ratio, rec))
    best.sort(key=lambda x: -x[0])
    snap = None
    # 자동으로 바꾸는 것은 같은 단어를 순서·띄어쓰기만 다르게 쓴 경우뿐이다 (글자가 비슷하다고 바꾸면 뜻이 달라질 수 있다)
    same = [r for _, r in best if sorted(r['name'].split()) == tokens]
    if same:
        snap = same[0]['name']
    return [{'name': r['name'], 'abbr': r['abbr']} for _, r in best[:4]], snap


def candidates(data):
    """컬럼 이름마다 용어정의서에서 같은 뜻일 만한 용어를 찾는다 (같은 단어를 쓴 용어를 먼저)."""
    import difflib
    std_terms, terms, _, _ = load(data)
    index = {}
    for rec in terms.values():
        for token in set(rec['name'].split()):
            index.setdefault(std_terms._norm(token), []).append(rec)
    out = {}
    for name in data['names']:
        key = std_terms._norm(name)
        tokens = [std_terms._norm(t) for t in name.split()]
        seen = {}
        for token in tokens:
            for rec in index.get(token, []):
                seen[rec['name']] = rec
        scored = []
        for rec in seen.values():
            shared = len({std_terms._norm(x) for x in rec['name'].split()} & set(tokens))
            scored.append((shared * 2 + difflib.SequenceMatcher(None, key, std_terms._norm(rec['name'])).ratio(), rec))
        scored.sort(key=lambda x: -x[0])
        found = [{'name': r['name'], 'abbr': r['abbr']} for _, r in scored[:8]]
        out[name] = found or similar(terms, name)[0]
    return {'candidates': out}


def mentioned(data):
    """설명에 적힌 컬럼명을 용어정의서에서 먼저 찾는다 (AI 가 짓기 전에).
    exact: 설명에 이름 그대로 들어 있는 용어 / alias: '성명(이름)' 처럼 앞의 말이 용어에 없을 때 대체어로 찾은 후보."""
    std_terms, terms, _, _ = load(data)
    text = ''.join(data['text'].split())
    recs = sorted(terms.values(), key=lambda r: -len(r['name'].replace(' ', '')))
    covered = [False] * len(text)
    exact = []
    for rec in recs:
        flat = rec['name'].replace(' ', '')
        if len(flat) < 2:
            continue
        start = text.find(flat)
        while start != -1:
            span = range(start, start + len(flat))
            if not any(covered[i] for i in span):
                for i in span:
                    covered[i] = True
                exact.append({'name': rec['name'], 'abbr': rec['abbr']})
                break
            start = text.find(flat, start + 1)
    have = {std_terms._norm(e['name']) for e in exact}
    alias = []
    for key, subs in (data.get('aliases') or {}).items():
        if std_terms._norm(key) in terms or std_terms._norm(key) in have:
            continue
        found = []
        for sub in subs:
            sub_norm = std_terms._norm(sub)
            if sub_norm in terms:
                found.append({'name': terms[sub_norm]['name'], 'abbr': terms[sub_norm]['abbr']})
        for sub in subs:
            for rec in terms.values():
                if sub in rec['name'].split() and all(f['name'] != rec['name'] for f in found):
                    found.append({'name': rec['name'], 'abbr': rec['abbr']})
        if found:
            alias.append({'asked': key, 'candidates': found[:8]})
    return {'exact': exact, 'alias': alias}


def search(data):
    """설명과 관련 있는 용어·단어만 골라 AI 에게 보여 줄 목록을 만든다 (글자 두 개 묶음이 겹친 수로 순위)."""
    std_terms, terms, words, _ = load(data)
    text = re.sub(r'\s+', '', data['text'])
    grams = {text[i:i + 2] for i in range(len(text) - 1) if re.match(r'[가-힣]{2}', text[i:i + 2])}

    def pick(table, limit):
        scored = []
        for key, rec in table.items():
            hit = sum(1 for g in {key[i:i + 2] for i in range(len(key) - 1)} if g in grams)
            if key in GENERIC or any(g in key for g in GENERIC[:1]):
                hit += 1
            if hit:
                scored.append((-hit, len(key), rec))
        scored.sort(key=lambda x: x[:2])
        return [{'name': r['name'], 'abbr': r['abbr'], 'dtype': dtype_of(r)} for _, _, r in scored[:limit]]

    gov, _ = load_gov(data.get('gov'))
    return {'terms': pick(terms, 220), 'words': pick(words, 160),
            'gov': pick({k: v for k, v in gov.items() if k not in words and k not in terms}, 90)}


def resolve(data):
    std_terms, terms, words, derived = load(data)
    gov, gov_count = load_gov(data.get('gov'))
    out = []
    for name in data['names']:
        resolver = std_terms.TermResolver(terms, words)
        physical, detail, missing = resolver.resolve(name)
        rec = terms.get(std_terms._norm(name))
        source = 'term' if rec else 'new' if missing else 'word'
        if source == 'new' and gov:
            # 프로젝트 사전에 없는 말은 공공 표준단어에서 먼저 찾는다. 다 찾으면 신규가 아니다
            again, _, left = std_terms.TermResolver(terms, {**gov, **words}).resolve(name)
            if not left:
                physical, source, missing = again, 'gov', list(missing)
                detail = f"공공 표준단어 사용 ({', '.join(missing)}) -> {again}"
        close, snap = similar(terms, name) if source != 'term' else ([], None)
        out.append({'name': name, 'physical': physical, 'source': source, 'detail': detail,
                    'missing': missing, 'dtype': dtype_of(rec) if rec else '', 'similar': close, 'snap': snap})
    return {'results': out, 'terms': len(terms), 'words': len(words) - derived, 'derived': derived, 'gov': gov_count}


def newwords(data):
    import report
    report.write_new_words(data['path'], data['words'])
    return {'path': data['path']}


def append(data):
    """용어정의서 복사본에 새 용어·단어를 채운다."""
    import xlsx_append
    std_terms, terms, words, _ = load({'terms': data['path']})
    missing = lambda name: list(std_terms.TermResolver(terms, words).resolve(name)[2])
    known = {key: rec['abbr'] for key, rec in {**terms, **words}.items()}
    report = xlsx_append.append(data['path'], data['out'], data['items'], missing, known, data.get('gov'), data.get('round'), data.get('author'), data.get('date'))
    return dict(report, file=data['out'])


command = sys.argv[2]
try:
    result = check() if command == 'check' else {'resolve': resolve, 'search': search, 'newwords': newwords, 'tables': tables, 'candidates': candidates, 'mentioned': mentioned, 'append': append}[command](json.load(sys.stdin))
except Exception as error:  # 화면에 이유를 글로 보여 주려고 오류를 돌려준다
    result = {'error': str(error) or error.__class__.__name__}
print(json.dumps(result, ensure_ascii=False))
