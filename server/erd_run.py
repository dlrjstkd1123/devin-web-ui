# -*- coding: utf-8 -*-
"""erdgen.py 를 그대로 쓰되, 이 ERD 의 공통 컬럼 규칙(PK 접두·감사컬럼)을 바꿔 끼워 실행한다.

사용: python erd_run.py <스킬 폴더> <규칙 JSON 또는 빈 문자열> <erdgen 인자...>
스킬 파일은 고치지 않는다.
"""
import json
import os
import sys

skill, rules_file = sys.argv[1], sys.argv[2]
sys.path.insert(0, os.path.join(skill, 'scripts'))

import erdgen  # noqa: E402
import spec  # noqa: E402

original = spec.load_rules


def load_rules(path=None):
    rules = original(path)
    if rules_file and os.path.exists(rules_file):
        with open(rules_file, encoding='utf-8') as f:
            override = json.load(f)
        for key in ('pk_prefix_column', 'audit_columns'):
            if key in override:
                rules[key] = override[key]
                rules['_explicit'] = True  # 화면에서 확인·수정한 값은 스킬의 자동 인식보다 우선
    return rules


erdgen.load_rules = load_rules

# 새 테이블 파란색·가운데 배치는 스킬의 선택 옵션(highlight_new, place_new)이다.
# org 의 스킬이 아직 옛 버전(newmark.py 없음)이면, 같은 코드를 이쪽 사본(newmark.py)으로 대신 적용한다.
if '--spec' in sys.argv and not hasattr(erdgen, 'newmark'):
    import importlib.util

    _spec_file = importlib.util.spec_from_file_location('newmark', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'newmark.py'))
    newmark = importlib.util.module_from_spec(_spec_file)
    _spec_file.loader.exec_module(newmark)
    _path = sys.argv[sys.argv.index('--spec') + 1]
    _model = spec.load_spec(_path)
    with open(_path, encoding='utf-8') as _f:
        _raw = json.load(_f)  # 옛 스킬의 spec 은 두 옵션을 모르므로 원본 JSON 에서 읽는다
    _write = erdgen.ErwinDoc.write

    def write(self, path):
        if getattr(self, 'rules', None) is not None:       # generate 가 만든 문서만
            try:
                self.reindex()
                made = [t.physical_name for t in _model.tables if t.physical_name in self.entities]
                ids = [self.entities[p].get('id') for p in made]
                if _raw.get('place_new') == 'center':
                    newmark.relocate(self, ids)
                if _raw.get('highlight_new'):
                    newmark.highlight(self, made, _model.modify)
            except Exception as error:                      # 색·배치 때문에 생성이 깨지면 안 된다
                print('색·배치 건너뜀:', error, file=sys.stderr)
        return _write(self, path)

    erdgen.ErwinDoc.write = write

sys.exit(erdgen.main(sys.argv[3:]))
