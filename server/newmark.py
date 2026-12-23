# -*- coding: utf-8 -*-
"""새로 만든 것을 눈에 띄게 한다 (선택 기능, spec 의 highlight_new / place_new).

- highlight(): 새 테이블(이름·컬럼 글자)과 기존 테이블에 추가한 컬럼의 글자를 파란색으로.
- relocate(): 새 테이블을 다이어그램 오른쪽 끝이 아니라 가운데 가까운 빈 자리로 옮기고,
  그 테이블에 이어진 관계선 좌표도 다시 맞춘다.

색은 ERwin 의 BGR 정수(0xBBGGRR)다. 순수한 파랑 RGB(0,0,255) = 16711680.
"""
from erwin_doc import E, prop_text

BLUE = 255 * 65536  # RGB(0, 0, 255)


def _set(props, name, value):
    node = props.find(E + name)
    if node is None:
        node = props.makeelement(E + name, {})
        props.append(node)
    node.text = str(value)
    node.attrib.pop('Derived', None)


def _attrs(ent, only=None):
    group = ent.find(E + 'Attribute_Groups')
    for a in (group if group is not None else []):
        props = a.find(E + 'AttributeProps')
        if props is not None and (only is None or prop_text(props, 'Physical_Name') in only):
            yield props


def highlight(doc, new_physicals, modify_specs):
    """새 테이블 전체와, 기존 테이블에 추가한 컬럼만 파랗게."""
    sd = doc.stored_display()
    for phys in new_physicals:
        ent = doc.entities.get(phys)
        if ent is None:
            continue
        for props in _attrs(ent):
            _set(props, 'Font_Color', BLUE)
        dobj = doc.drawing_object_for_entity(ent.get('id'), sd)
        props = dobj.find(E + 'Drawing_Object_EntityProps') if dobj is not None else None
        if props is not None:
            _set(props, 'Font_Color', BLUE)
    for m in modify_specs:
        ent = doc.entities.get(m.physical_name)
        added = {c.physical for c in m.add_columns}
        if ent is not None and added:
            for props in _attrs(ent, added):
                _set(props, 'Font_Color', BLUE)


def _rect(dobj):
    props = dobj.find(E + 'Drawing_Object_EntityProps')
    lr = prop_text(props, 'Location_Rectangle')
    nums = [int(float(x)) for x in lr.split()] if lr else []
    return props, nums if len(nums) == 4 else None


def _free_spots(others, count, w, h, gap=40, step=40):
    """중심에 가까운 순으로, 다른 도형과 겹치지 않는 자리를 count 개 찾는다."""
    left, top = min(r[0] for r in others), min(r[1] for r in others)
    right, bottom = max(r[2] for r in others), max(r[3] for r in others)
    cx, cy = (left + right) // 2 - w // 2, (top + bottom) // 2 - h // 2
    taken = list(others)
    spots = []
    cand = [(x, y) for x in range(left - w, right + 1, step) for y in range(top - h, bottom + 1, step)]
    cand.sort(key=lambda p: (p[0] - cx) ** 2 + (p[1] - cy) ** 2)
    for x, y in cand:
        box = (x, y, x + w, y + h)
        if any(box[0] < r[2] + gap and box[2] > r[0] - gap and box[1] < r[3] + gap and box[3] > r[1] - gap for r in taken):
            continue
        spots.append((x, y))
        taken.append(box)
        if len(spots) == count:
            break
    return spots


def relocate(doc, new_ent_ids):
    """새 테이블의 도형을 가운데 가까운 빈 자리로 옮기고 관계선을 다시 맞춘다."""
    sd = doc.stored_display()
    if sd is None:
        return 0
    new_ids = set(new_ent_ids)
    moving, fixed = [], []
    for dobj in doc.drawing_object_entities(sd):
        props, rect = _rect(dobj)
        if rect is None:
            continue
        (moving if prop_text(props, 'Model_Object_Ref') in new_ids else fixed).append((dobj, props, rect))
    if not moving or not fixed:
        return 0  # 기존 도형이 없으면 옮길 기준이 없다
    w, h = moving[0][2][2] - moving[0][2][0], moving[0][2][3] - moving[0][2][1]
    spots = _free_spots([r for _, _, r in fixed], len(moving), w, h)
    if len(spots) < len(moving):
        return 0  # 자리를 못 찾으면 원래 자리(오른쪽)에 둔다
    moved = {}
    for (dobj, props, rect), (x, y) in zip(moving, spots):
        new = [x, y, x + (rect[2] - rect[0]), y + (rect[3] - rect[1])]
        _set(props, 'Location_Rectangle', ' '.join(map(str, new)))
        anchor = props.find(E + 'Anchor_Point')
        if anchor is not None:
            anchor.text = f'{(new[0] + new[2]) // 2} {(new[1] + new[3]) // 2}'
        moved[dobj.get('id')] = new
    rects = {d.get('id'): r for d, _, r in fixed}
    rects.update(moved)
    group = sd.find(E + 'Drawing_Object_Relationship_Groups')
    for rel in (list(group) if group is not None else []):
        props = rel.find(E + 'Drawing_Object_RelationshipProps')
        if props is None:
            continue
        parent, child = prop_text(props, 'Parent_Drawing_Object_Ref'), prop_text(props, 'Child_Drawing_Object_Ref')
        if parent not in moved and child not in moved:
            continue
        p, c = rects.get(parent), rects.get(child)
        if p is None or c is None:
            continue
        px, py = (p[0] + p[2]) // 2, p[3]      # 부모 하단 중앙
        cx, cy = (c[0] + c[2]) // 2, c[1]      # 자식 상단 중앙
        _set(props, 'Location_Rectangle', f'{min(px, cx)} {min(py, cy)} {max(px, cx)} {max(py, cy)}')
        coords = props.find(E + 'Relationship_Coordinates_Array')
        if coords is not None:
            for node in coords:
                if node.get('index') == '0':
                    node.text = f'{px} {py}'
                elif node.get('index') == '1':
                    node.text = f'{cx} {cy}'
        _set(props, 'Mid_Point_Of_Relationship_Point', f'{(px + cx) // 2} {(py + cy) // 2}')
    return len(moved)
