# 항목표를 스킬의 엑셀 양식(unit-test-template.xlsx)에 채워 바탕화면에 저장한다. 역할마다 파일을 나눈다.
# 번호: 같은 중메뉴(화면명의 ' > ' 앞부분)는 같은 번호로 묶고, 일련번호는 번호-001 로 매긴다.
import sys, os, json, re, ctypes, datetime, warnings
warnings.filterwarnings('ignore')
skill = sys.argv[1]
sys.path.insert(0, os.path.join(skill, 'scripts', '_vendor'))
sys.path.insert(0, os.path.join(skill, 'scripts'))
data = json.loads(sys.stdin.buffer.read().decode('utf-8'))
try:
    import excel_test_report as et
    from openpyxl import load_workbook
    from copy import copy
    buf = ctypes.create_unicode_buffer(260)
    ctypes.windll.shell32.SHGetFolderPathW(None, 0x10, None, 0, buf)  # OneDrive 바탕화면도 따라간다
    desktop = buf.value or os.path.join(os.path.expanduser('~'), 'Desktop')
    name = re.sub(r'[\\/:*?"<>|\r\n]+', ' ', data.get('name') or '단위테스트').strip() or '단위테스트'
    stamp = datetime.datetime.now().strftime('%Y%m%d_%H%M%S')
    items = data['items']
    roles = list(dict.fromkeys(i['role'] for i in items))
    today = datetime.date.today()
    files = []
    for role in roles:
        rows = [i for i in items if i['role'] == role]
        menus = list(dict.fromkeys((i['screen'].split('>')[0]).strip() for i in rows))
        rows.sort(key=lambda i: menus.index((i['screen'].split('>')[0]).strip()))  # 같은 메뉴끼리 붙인다
        wb = load_workbook(os.path.join(skill, 'assets', 'unit-test-template.xlsx'))
        ws = wb['테스트내역']
        et._prepare_new_test_sheet(ws, len(rows))
        count, start, row = {}, {}, 3
        for i in rows:
            m = (i['screen'].split('>')[0]).strip()
            g = menus.index(m) + 1
            count[m] = count.get(m, 0) + 1
            start.setdefault(m, row)
            ws.cell(row, 2).value = f'{g}-{count[m]:03d}'
            ws.cell(row, 3).value = i['screen']
            ws.cell(row, 4).value = i['check']
            row += 1
        for m in menus:  # 번호 열: 메뉴별로 병합
            a, b = start[m], start[m] + count[m] - 1
            ws.cell(a, 1).value = menus.index(m) + 1
            ws.cell(a, 1).alignment = copy(ws.cell(a, 2).alignment)
            if b > a: ws.merge_cells(start_row=a, start_column=1, end_row=b, end_column=1)
        et._update_cover_and_history(wb, {'menu_name': name, 'document_name': f'단위테스트_{name}'}, today, 1, True)
        # 파일명은 스킬 규칙대로 <메뉴명>_단위테스트_1차.xlsx (역할이 여러 개면 메뉴명 뒤에 역할을 붙인다)
        role_part = '_' + re.sub(r'[\\/:*?<>|]', ' ', role).strip() if len(roles) > 1 else ''
        out = os.path.join(desktop, f'{name}{role_part}_단위테스트_1차.xlsx')
        base, ext = os.path.splitext(out); k = 1
        while os.path.exists(out):  # 같은 이름이 있으면 덮어쓰지 않고 번호를 붙인다
            k += 1; out = f'{base} ({k}){ext}'
        for sheet in wb.worksheets:  # 숨김은 항상 모두 푼다
            sheet.sheet_state = 'visible'
            for d in sheet.column_dimensions.values(): d.hidden = False; d.outlineLevel = 0
            for d in sheet.row_dimensions.values(): d.hidden = False; d.outlineLevel = 0
        wb.save(out)
        files.append(out)
    sys.stdout.buffer.write(json.dumps({'files': files, 'count': len(items)}, ensure_ascii=False).encode('utf-8'))
except Exception as e:
    sys.stdout.buffer.write(json.dumps({'error': f'파일을 만들지 못했습니다: {e}'}, ensure_ascii=False).encode('utf-8'))
