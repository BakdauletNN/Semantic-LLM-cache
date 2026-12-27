import unittest

from app.confidence import has_value_conflict, pair_features


class ConfidenceFeatureTests(unittest.TestCase):
    def test_detects_changed_hardware_budget_and_color_values(self):
        self.assertTrue(
            has_value_conflict(
                "Нужен игровой компьютер с Intel Core i9",
                "Нужен игровой компьютер с Intel Core i7",
            )
        )
        self.assertTrue(
            has_value_conflict(
                "I need a gaming PC under $1000",
                "I need a gaming PC under $2000",
            )
        )
        self.assertTrue(
            has_value_conflict("машина красная", "машина синяя")
        )

    def test_same_values_do_not_trigger_value_conflict(self):
        self.assertFalse(
            has_value_conflict(
                "Нужен игровой компьютер с Intel Core i9",
                "Подбери игровой ПК на Intel Core i9",
            )
        )
        self.assertEqual(
            0.0, pair_features("что купить i9", "подбери i9", 0.95)[3]
        )


if __name__ == "__main__":
    unittest.main()
