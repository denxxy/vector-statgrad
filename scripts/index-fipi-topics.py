#!/usr/bin/env python3
"""Build the topic catalogue from the official 2026 FIPI preparation guides."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from html import unescape
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import NamedTemporaryFile
from urllib.parse import quote, unquote, urlsplit

from pypdf import PdfReader
from pypdf.errors import PyPdfError


GUIDE_ROOT = 'https://doc.fipi.ru/navigator-podgotovki/navigator-ege/2026/'
BASE = 'E040A72A1A3DABA14C90C97E0B6EE7DC8'
PROFILE = 'AC437B34557F88EA4115D2F374B0A07B'
RUSSIAN = 'AF0ED3F2557F8FFC4C06F80B6803FD26'
COMPUTING = 'B9ACA5BBB2E19E434CD6BEC25284C67F'
SUBJECT = {BASE: 'Математика', PROFILE: 'Математика', RUSSIAN: 'Русский язык', COMPUTING: 'Информатика'}
GUIDES = {
    'Mat_baz_1_Chisla.pdf': (BASE, 'Числа, уравнения, неравенства и функции', {
        7: 'Функции и графики', 14: 'Арифметика',
        16: 'Алгебраические преобразования', 17: 'Уравнения', 18: 'Неравенства',
    }),
    'Mat_baz_2_praktik.pdf': (BASE, 'Практико-ориентированные задачи', {
        1: 'Арифметика', 2: 'Сравнение величин', 4: 'Вычисления по формуле',
        8: 'Логика и комбинаторика', 15: 'Доли, проценты и отношения',
    }),
    'Mat_baz_3_algebra.pdf': (BASE, 'Алгебра и арифметика', {
        3: 'Графики, диаграммы и таблицы', 5: 'Вероятность', 6: 'Наилучший выбор',
        19: 'Свойства чисел',
    }),
    'Mat_prof_1.pdf': (PROFILE, 'Алгебраические преобразования', {}),
    'Mat_prof_2_tekst.pdf': (PROFILE, 'Текстовые задачи', {
        16: 'Финансовая математика',
    }),
    'Mat_prof_3 uravnenia.pdf': (PROFILE, 'Уравнения', {
        9: 'Текстовые задачи', 10: 'Текстовые задачи', 16: 'Финансовая математика', 18: 'Задачи с параметром',
    }),
    'Mat_prof_4_neravenstva.pdf': (PROFILE, 'Неравенства', {
        16: 'Финансовая математика', 18: 'Задачи с параметром',
    }),
    'Mat_prof_5_funkcii.pdf': (PROFILE, 'Функции и графики', {
        8: 'Производная и её применение', 12: 'Производная и её применение',
        16: 'Финансовая математика', 18: 'Задачи с параметром',
    }),
    'Mat_prof_6_veroyatnost.pdf': (PROFILE, 'Вероятность', {}),
    'ru-1-fonetika.pdf': (RUSSIAN, 'Фонетика', {}),
    'ru-2-leksika-i-frazeologija.pdf': (RUSSIAN, 'Лексика и фразеология', {}),
    'ru-3-grammatika-morfologija.pdf': (RUSSIAN, 'Морфология', {}),
    'ru-4-grammatika-sintaksis.pdf': (RUSSIAN, 'Синтаксис', {}),
    'ru-5-orfografija.pdf': (RUSSIAN, 'Орфография', {}),
    'ru-6-punktuacija.pdf': (RUSSIAN, 'Пунктуация', {}),
    'ru-7-vyrazitelnost-russkoj-rechi.pdf': (RUSSIAN, 'Выразительность речи', {}),
    'ru-8-rech.pdf': (RUSSIAN, 'Речь и работа с текстом', {}),
    'ru-tren.pdf': (RUSSIAN, 'Тренировочные материалы', {}),
    'Inf_1_gramotnost.pdf': (COMPUTING, 'Цифровая грамотность', {}),
    'Inf_2_teoriya.pdf': (COMPUTING, 'Теоретические основы информатики', {
        2: 'Логические выражения', 14: 'Системы счисления', 15: 'Логические выражения',
    }),
    'Inf_3_algoritm.pdf': (COMPUTING, 'Алгоритмы и программирование', {}),
    'Inf_4_tehnologii.pdf': (COMPUTING, 'Информационные технологии', {}),
}
LINK = re.compile(
    r'https?://ege\.fipi\.ru/bank/(?:index\.php)?\s*\?\s*'
    r'(?:proj\s*=\s*(?P<project>[a-f0-9]{31,33})\s*&\s*qid\s*=\s*(?P<id>[a-f0-9]{6})'
    r'|qid\s*=\s*(?P<reverse_id>[a-f0-9]{6})\s*&\s*proj\s*=\s*(?P<reverse_project>[a-f0-9]{31,33}))(?![a-f0-9])',
    re.I,
)
HEADING = re.compile(r'^\s*Задани[ея]\s*№?\s*(\d{1,2})\b', re.I | re.M)
RUSSIAN_CODE = re.compile(r'\bНомер\s*:\s*([a-f0-9]{6})\b', re.I)
COMPUTING_CODE = re.compile(r'^[ \t]*([a-f0-9]{6})[ \t]*$', re.I | re.M)
PRACTICE = re.compile(r'Какие\s+задания\s+открытого\s+банка\s+выполнить\s+для\s+тренировки', re.I)


def matches(text, project):
    for link in LINK.finditer(text):
        match = (link['project'] or link['reverse_project']).upper()
        if match == project:
            yield link.start(), (link['id'] or link['reverse_id']).upper()


def scan(data, project, default, number_topics):
    records = {}
    annotations = {}
    number = None
    in_practice = False
    for page, data_page in enumerate(PdfReader(BytesIO(data)).pages, start=1):
        text = unescape(data_page.extract_text() or '')
        for item in data_page.get('/Annots', []):
            action = item.get_object().get('/A', {})
            for _, code in matches(unescape(str(action.get('/URI', ''))), project):
                annotations.setdefault(code, (default, page))
        practice = PRACTICE.search(text)
        if practice:
            in_practice = True
            text = text[practice.end():]
            number = None
        codes = list(matches(text, project))
        if project == RUSSIAN:
            codes.extend((match.start(), match[1].upper()) for match in RUSSIAN_CODE.finditer(text))
        if project == COMPUTING and in_practice:
            codes.extend((match.start(), match[1].upper()) for match in COMPUTING_CODE.finditer(text))
        headings = iter(HEADING.finditer(text))
        header = next(headings, None)
        for offset, code in sorted(codes):
            while header and header.start() < offset:
                number = int(header[1])
                header = next(headings, None)
            topic = number_topics.get(number, default)
            records.setdefault(code, (topic, page))
        if header:
            number = int(header[1])
            for remaining in headings:
                number = int(remaining[1])
    # Several printed maths codes point at a different code in the PDF link annotation.
    # Prefer the visible official lists when they are present.
    return records or annotations


def read_guide(name, folder):
    if folder:
        return (folder / name).read_bytes()
    return subprocess.run(['curl', '-fsSL', '--proto', '=https', '--proto-redir', '=https',
                           '--connect-timeout', '8', '--max-time', '180', '--retry', '1',
                           GUIDE_ROOT + quote(name)], check=True, capture_output=True).stdout


def collect(folder, math_index):
    known_math = defaultdict(dict)
    for task in json.loads(math_index.read_text(encoding='utf-8'))['tasks']:
        for url in task['referenceUrls']:
            path = urlsplit(url)
            if path.fragment.startswith('page='):
                name = unquote(path.path.rsplit('/', 1)[-1])
                known_math[name][task['fipiId']] = int(path.fragment[5:])

    def collect_guide(item):
        name, (project, default, number_topics) = item
        try:
            records = scan(read_guide(name, folder), project, default, number_topics)
            if not records and known_math[name]:
                raise ValueError('Не найдены коды заданий.')
        except (OSError, ValueError, PyPdfError, subprocess.CalledProcessError) as error:
            print(f'{name}: {error}', file=sys.stderr)
            if not known_math[name]:
                raise
            records = {code: (default, page) for code, page in known_math[name].items()}
        url = GUIDE_ROOT + quote(name)
        by_topic = defaultdict(list)
        for code, (topic, page) in records.items():
            by_topic[topic].append((code, page))
        if not by_topic:
            by_topic[default] = []
        return [{'subject': SUBJECT[project], 'topic': topic, 'project': project,
                 'guideUrl': url + (f'#page={min(page for _, page in codes)}' if codes else ''),
                 'ids': sorted(code for code, _ in codes)} for topic, codes in by_topic.items()]

    with ThreadPoolExecutor(max_workers=5) as pool:
        groups = [group for result in pool.map(collect_guide, GUIDES.items()) for group in result]
    return {'exam': 'ЕГЭ', 'year': 2026, 'groups': groups}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--guides', type=Path, help='Directory with downloaded official PDFs')
    parser.add_argument('--math-index', type=Path, default=Path('output/fipi-math-index.json'))
    parser.add_argument('--output', type=Path, default=Path('output/fipi-topic-index.json'))
    args = parser.parse_args()
    index = collect(args.guides, args.math_index)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(mode='w', encoding='utf-8', dir=args.output.parent, delete=False) as file:
        temporary = Path(file.name)
        try:
            json.dump(index, file, ensure_ascii=False, indent=2)
            file.write('\n')
            file.close()
            temporary.replace(args.output)
        finally:
            temporary.unlink(missing_ok=True)
    codes = {(group['project'], code) for group in index['groups'] for code in group['ids']}
    print(f'{len(codes)} кодов ФИПИ: {args.output}')


if __name__ == '__main__':
    main()
