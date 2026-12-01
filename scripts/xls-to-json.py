#!/usr/bin/env python3
"""Convert the school's .xls or .xlsx course list to JSON for import-course-catalog.js.

Install xlrd 2.x for .xls or openpyxl for .xlsx in a Python virtual environment.
Usage: python scripts/xls-to-json.py 课程一览.xlsx > data/catalog.json
"""
import json
import sys
from pathlib import Path


REQUIRED_COLUMNS = {'课程号', '课程名称', '上课教师工号', '上课教师姓名'}


def cell_text(value):
    if value is None:
        return ''
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def workbook_rows(filename):
    suffix = Path(filename).suffix.lower()
    if suffix == '.xls':
        import xlrd

        with xlrd.open_workbook(filename) as workbook:
            sheet = workbook.sheet_by_index(0)
            for index in range(sheet.nrows):
                yield sheet.row_values(index)
    elif suffix == '.xlsx':
        from openpyxl import load_workbook

        workbook = load_workbook(filename, read_only=True, data_only=True)
        try:
            yield from workbook.worksheets[0].iter_rows(values_only=True)
        finally:
            workbook.close()
    else:
        raise ValueError('仅支持 .xls 和 .xlsx 格式。')


def convert(filename):
    raw_rows = workbook_rows(filename)
    try:
        header = [cell_text(value) for value in next(raw_rows, ())]
        if not REQUIRED_COLUMNS.issubset(header):
            raise ValueError('第一行不是课程一览表头。')
        rows = []
        for raw_row in raw_rows:
            row = {key: cell_text(value) for key, value in zip(header, raw_row) if key}
            if any(row.values()):
                rows.append(row)
        return rows
    finally:
        raw_rows.close()


def main():
    if len(sys.argv) != 2:
        sys.stderr.write('用法：python scripts/xls-to-json.py <课程一览.xls 或 .xlsx>\n')
        sys.exit(2)
    try:
        rows = convert(sys.argv[1])
    except ValueError as error:
        sys.stderr.write(f'{error}\n')
        sys.exit(1)
    json.dump(rows, sys.stdout, ensure_ascii=False)


if __name__ == '__main__':
    main()
