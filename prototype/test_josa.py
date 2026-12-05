"""Unit tests for Josa's Kiwi -> KRDict mapping logic."""

import collections
import unittest

import josa


def make_entry(
    term,
    pos="",
    unit="단어",
    level=0,
    homonym=0,
    gloss="",
    defn="",
    entry_id="1",
):
  return josa.DictEntry(entry_id, term, homonym, pos, unit, level, gloss, defn)


class FakeToken:

  def __init__(self, form, tag, wp=0, start=0):
    self.form = form
    self.tag = tag
    self.word_position = wp
    self.start = start


class MappingTest(unittest.TestCase):

  def setUp(self):
    self.index = collections.defaultdict(list)
    entries = [
        make_entry("배", pos="명사", level=3, homonym=1, gloss="belly"),
        make_entry("배", pos="명사", level=2, homonym=2, gloss="pear"),
        make_entry("배", pos="동사", level=1, homonym=3, gloss="soak"),
        make_entry("만들다", pos="동사", level=3, gloss="make"),
        make_entry("공부하다", pos="동사", level=3, gloss="study"),
        make_entry("유익하다", pos="형용사", level=2, gloss="useful"),
        make_entry("혹독히", pos="부사", level=1, gloss="harshly"),
        make_entry("획일적", pos="명사", level=1, gloss="uniform"),
        make_entry("걸리적거리다", pos="동사", level=1, gloss="get in the way"),
        make_entry("-거리다", pos="접사", level=2, defn="repeated action"),
        make_entry("이다", pos="조사", gloss="ida", defn="copula"),
        make_entry("를", pos="조사", gloss="reul", defn="object particle"),
        make_entry("-었-", pos="어미", gloss="-eot-", defn="past tense"),
        make_entry("-ㄹ", pos="어미", gloss="-l", defn="adnominal"),
        make_entry("-ㅂ니다", pos="어미", gloss="-pnida", defn="formal"),
        make_entry("-에요", pos="어미", gloss="-eyo", defn="polite copula"),
        make_entry("-ㄴ가", pos="어미", gloss="-nga", defn="question"),
        make_entry("-어야지", pos="어미", gloss="-eoyaji", defn="should"),
        make_entry("-으십시오", pos="어미", gloss="-eusipsio", defn="please"),
        make_entry("-거든요", pos="", unit="문법‧표현", defn="because"),
        make_entry("그럼", pos="감탄사", level=3, gloss="of course"),
        make_entry("해괴하다", pos="형용사", level=1, gloss="bizarre"),
    ]
    for e in entries:
      self.index[e.term].append(e)
    for items in self.index.values():
      items.sort(key=lambda e: (-e.level, e.homonym))

  def test_jongseong_normalization(self):
    self.assertEqual(josa.normalize_jamo("ᆯ"), "ㄹ")
    self.assertEqual(josa.normalize_jamo("ᆸ니다"), "ㅂ니다")
    self.assertEqual(josa.normalize_jamo("ᆫ가요"), "ㄴ가요")

  def test_homonym_pos_and_level_ranking(self):
    noun = josa.lookup_token("배", "NNG", self.index)
    self.assertEqual(noun.gloss, "belly")
    self.assertEqual(noun.pos, "명사")

  def test_predicate_and_copula(self):
    self.assertEqual(josa.lookup_token("만들", "VV", self.index).term, "만들다")
    self.assertEqual(josa.lookup_token("이", "VCP", self.index).term, "이다")
    self.assertEqual(
        josa.lookup_token("거리", "VV", self.index).term, "-거리다"
    )

  def test_endings_and_fallbacks(self):
    self.assertEqual(josa.lookup_token("었", "EP", self.index).term, "-었-")
    self.assertEqual(josa.lookup_token("ᆯ", "ETM", self.index).term, "-ㄹ")
    self.assertEqual(
        josa.lookup_token("ᆸ니다", "EF", self.index).term, "-ㅂ니다"
    )
    self.assertEqual(josa.lookup_token("예요", "EF", self.index).term, "-에요")
    self.assertEqual(josa.lookup_token("ᆫ가요", "EF", self.index).term, "-ㄴ가")
    self.assertEqual(
        josa.lookup_token("어야죠", "EF", self.index).term, "-어야지"
    )
    self.assertEqual(
        josa.lookup_token("거든요", "EF", self.index).term, "-거든요"
    )

  def test_interjection_and_xr_fallbacks(self):
    self.assertEqual(josa.lookup_token("그럼요", "IC", self.index).term, "그럼")
    self.assertEqual(
        josa.lookup_token("해괴", "XR", self.index).term, "해괴하다"
    )

  def test_merge_derived_stems_and_ep_ef(self):
    toks = [
        FakeToken("공부", "NNG", wp=0),
        FakeToken("하", "XSV", wp=0),
        FakeToken("유익", "NNG", wp=1),
        FakeToken("하", "XSA", wp=1),
        FakeToken("혹독", "XR", wp=2),
        FakeToken("히", "XSM", wp=2),
        FakeToken("획일", "XR", wp=3),
        FakeToken("적", "XSN", wp=3),
        FakeToken("걸리적", "XR", wp=4),
        FakeToken("거리", "VV", wp=4),
        FakeToken("으시", "EP", wp=5),
        FakeToken("ᆸ시오", "EF", wp=5),
    ]
    merged = [(f, t) for f, t, _, _ in josa.merge_tokens(toks, self.index)]
    self.assertEqual(
        merged,
        [
            ("공부하", "VV"),
            ("유익하", "VA"),
            ("혹독히", "MAG"),
            ("획일적", "NNG"),
            ("걸리적거리", "VV"),
            ("으십시오", "EF"),
        ],
    )

  def test_short_meaning_prefers_defn_for_grammar(self):
    particle = self.index["를"][0]
    self.assertEqual(particle.short_meaning(), "object particle")
    noun = self.index["배"][0]
    self.assertEqual(noun.short_meaning(), "belly")


if __name__ == "__main__":
  unittest.main()
