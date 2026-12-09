#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
M1 契约测试 unittest 兼容入口（v2）
==================================
真实断言类 M1ContractTests 已并入 tests/verify_m1.py（按其模块内定义的
28 个 test_* 方法执行真实 assertEqual / assertTrue / assertRegex）。

运行：
    python -m unittest tests.test_m1_contracts -v
    python tests/test_m1_contracts.py -v
    python tests/verify_m1.py            # 14 类检查 + unittest 套件 + 落盘报告

v2 修正：v1 的 test_08 / test_17 / test_26 沿用了与 verify_m1.py v1 相同的
三处解析 Bug（compose 锚点未展开、全文正则误把文件名当事件名、UPDATE 正则
强求 WHERE COALESCE 尾巴），已随 verify_m1.py v2 一并重写，不再重复维护两份逻辑。
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from verify_m1 import M1ContractTests  # noqa: E402,F401


if __name__ == "__main__":
    unittest.main(verbosity=2)
