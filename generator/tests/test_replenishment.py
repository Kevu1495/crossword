import sys
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/"scripts"))
from replenish_inventory import select_modes, MODES

class InventoryTests(unittest.TestCase):
    def test_healthy_inventory_is_noop(self):
        rows=[{"size":s,"difficulty":d,"published":20,"recent_repeats":0} for s,d in MODES]
        self.assertEqual(select_modes(rows),[])

    def test_low_stock_and_repeat_demand(self):
        rows=[{"size":s,"difficulty":d,"published":20,"recent_repeats":0} for s,d in MODES]
        rows[0]["published"]=4
        rows[1]["recent_repeats"]=5
        self.assertEqual(select_modes(rows),["7:easy","7:medium"])

    def test_bounded_modes_and_missing_stock(self):
        self.assertEqual(len(select_modes([])),3)
