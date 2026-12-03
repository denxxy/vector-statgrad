#!/usr/bin/env python3
"""Index official FIPI mathematics task links from public web sources."""

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from html import unescape
from html.parser import HTMLParser
from io import BytesIO
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import NamedTemporaryFile
from urllib.parse import parse_qs, quote, unquote, urlencode, urljoin, urlsplit

from pypdf import PdfReader
from pypdf.errors import PyPdfError


NAVIGATOR = 'https://fipi.ru/navigator-podgotovki/navigator-ege'
BANK = 'https://ege.fipi.ru/bank/index.php'
PROJECTS = {
    'E040A72A1A3DABA14C90C97E0B6EE7DC8': 'base',
    'AC437B34557F88EA4115D2F374B0A07B': 'profile',
}
GUIDE_NAME = re.compile(r'(?:mat_(?:baz|prof)|matematika[-_]|mr_matematika_).*\.pdf$', re.I)
PROJECT_PATTERN = '|'.join(PROJECTS)
# PDF text may wrap a printed URL between its query parameters.
PRINTED_LINK = re.compile(
    r'https?://ege\.fipi\.ru/bank/(?:index\.php)?\s*\?\s*'
    rf'(?:proj=(?:{PROJECT_PATTERN})\s*&\s*qid=[0-9A-F]{{6}}'
    rf'|qid=[0-9A-F]{{6}}\s*&\s*proj=(?:{PROJECT_PATTERN}))(?![0-9A-F])',
    re.I,
)


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        if tag in ('a', 'area'):
            href = dict(attrs).get('href')
            if href:
                self.urls.append(href)


def get(url, *, retry=False):
    options = ['curl', '--fail', '--silent', '--show-error', '--location',
               '--proto', '=https', '--proto-redir', '=https', '--max-time', '15',
               '--connect-timeout', '5']
    if retry:
        options += ['--retry', '2', '--retry-max-time', '25']
    response = subprocess.run([*options, url], capture_output=True, check=False)
    if response.returncode:
        raise ValueError(response.stderr.decode(errors='replace').strip() or f'curl {response.returncode}')
    return response.stdout


def html_links(data, url):
    links = Links()
    links.feed(data.decode('utf-8-sig', errors='replace'))
    return (urljoin(url, href) for href in links.urls)


def bank_reference(url):
    parts = urlsplit(url.strip())
    if parts.scheme not in ('http', 'https') or parts.netloc.lower() != 'ege.fipi.ru':
        return None
    if parts.path not in ('/bank/', '/bank/index.php'):
        return None
    query = parse_qs(parts.query)
    project = query.get('proj', [''])[0].upper()
    code = query.get('qid', [''])[0].upper()
    if project in PROJECTS and re.fullmatch(r'[0-9A-F]{6}', code):
        return project, code
    return None


def bank_url(project, code=None):
    query = {'proj': project}
    if code:
        query['qid'] = code
    return f'{BANK}?{urlencode(query)}'


def discover_guides(data):
    for url in html_links(data, NAVIGATOR):
        parts = urlsplit(url)
        path = unquote(parts.path)
        if (parts.scheme == 'https' and parts.netloc == 'doc.fipi.ru'
                and GUIDE_NAME.match(Path(path).name)):
            yield f'https://doc.fipi.ru{quote(path, safe="/")}'


def pdf_links(data):
    reader = PdfReader(BytesIO(data))
    for number, page in enumerate(reader.pages, start=1):
        for item in page.get('/Annots', []):
            action = item.get_object().get('/A', {})
            url = action.get_object().get('/URI', '') if action else ''
            if isinstance(url, str):
                yield number, url
        content = unescape(page.extract_text() or '')
        for match in PRINTED_LINK.finditer(content):
            yield number, re.sub(r'\s+', '', match.group())


def scan_source(kind, url):
    # Keep one occurrence per source page even if the PDF has both text and a hyperlink.
    results = set()
    try:
        data = get(url, retry=kind == 'navigator-pdf')
        if kind == 'navigator-pdf':
            links = pdf_links(data)
        else:
            links = ((None, link) for link in html_links(data, url))
        for page, link in links:
            ref = bank_reference(link)
            if ref:
                results.add((*ref, page))
    except (OSError, ValueError, PyPdfError) as error:
        return results, {'kind': kind, 'url': url, 'status': 'error', 'error': str(error)}
    return results, {'kind': kind, 'url': url, 'status': 'ok',
                     'taskCount': len({(project, code) for project, code, _ in results})}


def collect():
    guides = sorted(set(discover_guides(get(NAVIGATOR, retry=True))))
    if not guides:
        raise ValueError('На странице навигатора не найдены материалы по математике.')
    jobs = [('bank-html', bank_url(project)) for project in PROJECTS]
    jobs.extend(('navigator-pdf', url) for url in guides)
    records = defaultdict(list)
    sources = []
    with ThreadPoolExecutor(max_workers=3) as pool:
        for matches, source in pool.map(lambda job: scan_source(*job), jobs):
            sources.append(source)
            for project, code, page in sorted(matches):
                location = source['url'] + (f'#page={page}' if page else '')
                records[project, code].append(location)
    tasks = []
    for project, code in sorted(records, key=lambda ref: (PROJECTS[ref[0]], ref[1])):
        tasks.append({'subject': 'Математика', 'fipiLevel': PROJECTS[project],
                      'fipiId': code, 'sourceUrl': bank_url(project, code),
                      'referenceUrls': records[project, code]})
    if not tasks:
        raise ValueError('Не найдено ни одного кода задания ФИПИ.')
    by_level = Counter(task['fipiLevel'] for task in tasks)
    return {'exam': 'ЕГЭ', 'dataset': 'fipi-math-task-links', 'completeBank': False,
            'navigatorUrl': NAVIGATOR, 'total': len(tasks),
            'byLevel': {level: by_level[level] for level in PROJECTS.values()},
            'sources': sources, 'tasks': tasks}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=Path('output/fipi-math-index.json'))
    args = parser.parse_args()
    try:
        report = collect()
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(mode='w', encoding='utf-8', dir=args.output.parent, delete=False) as file:
            temporary = Path(file.name)
            try:
                json.dump(report, file, ensure_ascii=False, indent=2)
                file.write('\n')
                file.close()
                temporary.replace(args.output)
            finally:
                temporary.unlink(missing_ok=True)
    except (OSError, ValueError) as error:
        parser.exit(1, f'{error}\n')
    for source in report['sources']:
        if source['status'] == 'error':
            print(f"{source['url']}: {source['error']}", file=sys.stderr)
    print(f"{report['total']} ссылок ({report['byLevel']['base']} базовый, "
          f"{report['byLevel']['profile']} профиль): {args.output}")


if __name__ == '__main__':
    main()
