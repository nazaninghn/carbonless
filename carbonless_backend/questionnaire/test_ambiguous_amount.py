"""An amount that can be read two ways is refused when it is entered (audit/stage10, finding 9).

"2,500" and "2.500" were read as 2500 everywhere. For electricity typed "15.000 kWh" that is what was meant; for a
refrigerant refill typed "2,500 kg" in the Turkish way it is 2.5 kg, saved a thousand times too large. Nothing in
the text says which, so the owner decided that such an amount is not accepted: the person is told to type 2500, or
2,5000 for the decimal. What is already saved is calculated as before.
"""
from chat.local_parser import ambiguous_number_message, is_ambiguous_number, parse_localized_number

from .carboniq_validation import validate_generic_step
from .step_entries import _number
from .tests import TestCase


class AmbiguousAmountRuleTests(TestCase):
    def test_one_separator_and_exactly_three_digits_is_ambiguous(self):
        for text in ('2,500', '2.500', '15.000', '15,000', '125.500', ' 2,500 '):
            self.assertTrue(is_ambiguous_number(text), text)

    def test_everything_that_reads_one_way_is_not(self):
        for text in ('2500', '2,5', '2.5', '2,5000', '2.1250', '0.825', '0,469', '1.250,5', '1.250.000',
                     '1250.500', '', 'abc', '12'):
            self.assertFalse(is_ambiguous_number(text), text)
        self.assertFalse(is_ambiguous_number(2.5))          # a JSON number is the number it is
        self.assertFalse(is_ambiguous_number(None))

    def test_the_message_says_what_to_type_in_both_languages(self):
        en = ambiguous_number_message('2,500', 'en')
        self.assertIn('"2,500" can be read two ways', en)
        self.assertIn('2500', en)
        self.assertIn('2.5000', en)
        tr = ambiguous_number_message('2,500', 'tr')
        self.assertIn('iki şekilde okunabilir', tr)
        self.assertIn('2,5000', tr)

    def test_what_the_message_asks_for_is_read_as_meant(self):
        self.assertEqual(parse_localized_number('2500'), 2500.0)
        self.assertEqual(parse_localized_number('2,5000'), 2.5)
        self.assertEqual(parse_localized_number('2.5000'), 2.5)
        self.assertEqual(_number('2.1250'), 2.125)          # what the browser sends for a typed 2,1250


class AmbiguousAmountAtEntryTests(TestCase):
    def test_a_plain_amount_is_refused_and_the_clear_forms_are_accepted(self):
        ok, error = validate_generic_step('4A-1', {'answer': '15.000 kWh'}, lang='en')
        self.assertFalse(ok)
        self.assertIn('can be read two ways', error)
        self.assertIn('15000', error)
        for clear in ('15000 kWh', '15.0000 kWh', '2.5 kWh'):
            self.assertEqual(validate_generic_step('4A-1', {'answer': clear}, lang='en'), (True, None), clear)

    def test_the_message_is_in_the_language_of_the_request(self):
        _ok, error = validate_generic_step('4A-1', {'answer': '15.000 kWh'}, lang='tr')
        self.assertIn('iki şekilde okunabilir', error)

    def test_a_field_of_a_compound_answer_is_refused(self):
        ok, error = validate_generic_step('3D-4', {'answer': {'refill_kg': '2.500', 'capacity_kg': '8000'}}, lang='en')
        self.assertFalse(ok)
        self.assertIn('2500', error)
        self.assertEqual(
            validate_generic_step('3D-4', {'answer': {'refill_kg': '2.5', 'capacity_kg': '8'}}, lang='en'), (True, None))

    def test_a_fuel_amount_in_a_loop_is_refused(self):
        ok, error = validate_generic_step('3A-5', {'answer': {'diesel': '2.500 litre'}}, lang='en')
        self.assertFalse(ok)
        self.assertIn('can be read two ways', error)
        self.assertEqual(validate_generic_step('3A-5', {'answer': {'diesel': '2500 litre'}}, lang='en'), (True, None))


class SavedAnswersAreNotReinterpretedTests(TestCase):
    """The rule is about entry. An answer saved earlier keeps the amount it was calculated with."""

    def test_a_saved_grouped_amount_is_still_calculated_as_thousands(self):
        self.assertEqual(_number('15.000'), 15000.0)
        self.assertEqual(_number('2,500'), 2500.0)
        self.assertEqual(parse_localized_number('15.000'), 15000.0)
