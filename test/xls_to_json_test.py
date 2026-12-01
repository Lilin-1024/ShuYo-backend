import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location(
    'xls_to_json', Path(__file__).resolve().parents[1] / 'scripts/xls-to-json.py'
)
converter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(converter)


class CourseListConversionTest(unittest.TestCase):
    def test_cells_keep_text_ids_and_normalize_numbers_and_blanks(self):
        sheet = (
            ('课程号', '课程名称', '上课教师工号', '上课教师姓名', '课程学分', '教师职称'),
            (' 00123 ', '高数', '01001;T-002', '张三;李四', 4.0, None),
            (123.0, '英语', 2001.0, '王五', 1.5, '讲师'),
            (None, None, '', '', None, None),
        )
        with patch.object(converter, 'workbook_rows', return_value=(row for row in sheet)):
            self.assertEqual(converter.convert('catalog.xlsx'), [
                {'课程号': '00123', '课程名称': '高数', '上课教师工号': '01001;T-002',
                 '上课教师姓名': '张三;李四', '课程学分': '4', '教师职称': ''},
                {'课程号': '123', '课程名称': '英语', '上课教师工号': '2001',
                 '上课教师姓名': '王五', '课程学分': '1.5', '教师职称': '讲师'},
            ])

    def test_missing_identity_headers_are_rejected(self):
        with patch.object(converter, 'workbook_rows', return_value=(row for row in [('课程号', '上课教师工号')])):
            with self.assertRaisesRegex(ValueError, '表头'):
                converter.convert('catalog.xls')
