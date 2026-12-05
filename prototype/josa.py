#!/usr/bin/env python3
"""Break down Korean sentences with Kiwi and map each morpheme to KRDict."""

import argparse
import collections
import glob
import io
import os
import random
import re
import sys
import xml.etree.ElementTree as ET

DEFAULT_XML_DIR = os.path.expanduser("~/Dev/krdict/krdict-xml-20260619")
CONTROL_CHARS = re.compile(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]")
LEVELS = {"초급": 3, "중급": 2, "고급": 1}

# Hangul Jongseong (U+11A8..U+11C2) -> Compatibility Jamo (U+3131..U+314E).
JONGSEONG_TO_COMPAT = str.maketrans(
    "ᆨᆩᆪᆫᆬᆭᆮᆯᆰᆱᆲᆳᆴᆵᆶᆷᆸᆹᆺᆻᆼᆽᆾᆿᇀᇁᇂ",
    "ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ",
)

# Kiwi tags that are punctuation / symbols / non-Korean (not dictionary words).
SKIP_TAGS = {
    "SF",
    "SP",
    "SS",
    "SSO",
    "SSC",
    "SE",
    "SO",
    "SW",
    "SB",
    "SH",
    "SL",
    "SN",
    "W_URL",
    "W_EMAIL",
    "W_MENTION",
    "W_HASHTAG",
    "W_SERIAL",
    "W_EMOJI",
    "Z_CODA",
    "Z_SIOT",
    "UN",
}

# Preferred KRDict partOfSpeech values for each Kiwi POS tag.
TAG_TO_POS = {
    "NNG": ("명사", "의존 명사"),
    "NNP": ("명사",),
    "NNB": ("의존 명사", "명사"),
    "NR": ("수사", "명사", "관형사"),
    "NP": ("대명사",),
    "VV": ("동사", "보조 동사", "접사"),
    "VA": ("형용사", "보조 형용사"),
    "VX": ("보조 동사", "보조 형용사", "동사", "형용사"),
    "VCP": ("조사",),
    "VCN": ("형용사",),
    "MM": ("관형사",),
    "MAG": ("부사",),
    "MAJ": ("부사",),
    "IC": ("감탄사",),
    "JKS": ("조사",),
    "JKC": ("조사",),
    "JKG": ("조사",),
    "JKO": ("조사",),
    "JKB": ("조사",),
    "JKV": ("조사",),
    "JKQ": ("조사",),
    "JX": ("조사",),
    "JC": ("조사",),
    "EP": ("어미",),
    "EF": ("어미", "품사 없음", ""),
    "EC": ("어미", "품사 없음", ""),
    "ETN": ("어미",),
    "ETM": ("어미",),
    "XPN": ("접사",),
    "XSN": ("접사",),
    "XSV": ("접사", "동사"),
    "XSA": ("접사", "형용사"),
    "XSM": ("접사",),
    "XR": ("명사", "형용사", "부사"),
}

PREDICATE_TAGS = {"VV", "VA", "VX", "VCP", "VCN"}
ENDING_TAGS = {"EP", "EF", "EC", "ETN", "ETM"}
PARTICLE_TAGS = {"JKS", "JKC", "JKG", "JKO", "JKB", "JKV", "JKQ", "JX", "JC"}
# KRDict POS where Equivalent/lemma is romanization; definition has the meaning.
GRAMMAR_POS = {"조사", "어미", "보조 동사", "보조 형용사", "접사"}


class DictEntry:
  __slots__ = ("id", "term", "homonym", "pos", "unit", "level", "gloss", "defn")

  def __init__(self, entry_id, term, homonym, pos, unit, level, gloss, defn):
    self.id = entry_id
    self.term = term
    self.homonym = homonym
    self.pos = pos
    self.unit = unit
    self.level = level
    self.gloss = gloss
    self.defn = defn

  def short_meaning(self, max_len=60):
    """Compact meaning for tables: definition for grammar, gloss for words."""
    use_defn = self.pos in GRAMMAR_POS or self.unit == "문법‧표현"
    text = (self.defn if use_defn else self.gloss) or self.defn or self.gloss
    text = text.lstrip("#").strip()
    if len(text) > max_len:
      text = text[: max_len - 1].rstrip() + "…"
    return text


def normalize_jamo(text):
  return text.translate(JONGSEONG_TO_COMPAT)


def join_jamo(left, right):
  """Compose a trailing jongseong at the start of right onto left if open."""
  if left and right and "\u11a8" <= right[0] <= "\u11c2":
    code = ord(left[-1])
    if 0xAC00 <= code <= 0xD7A3 and (code - 0xAC00) % 28 == 0:
      composed = chr(code + (ord(right[0]) - 0x11A7))
      return left[:-1] + composed + right[1:]
  return left + right


def base_tag(tag):
  """Strip Kiwi irregular markers like VV-I / VA-R -> VV / VA."""
  return tag.split("-", 1)[0]


def feat_dict(el):
  return {f.get("att"): f.get("val") for f in el.findall("feat")}


def load_krdict(xml_dir, lang="en", collect_examples=False):
  """Load minimal KRDict index {term: [DictEntry]} and optional sentences."""
  lang_ko = "프랑스어" if lang == "fr" else "영어"
  paths = sorted(glob.glob(os.path.join(xml_dir, "*.xml")))
  if not paths:
    raise FileNotFoundError(f"No .xml files in {xml_dir}")
  by_term = collections.defaultdict(list)
  examples = []
  for path in paths:
    with open(path, "rb") as f:
      raw = CONTROL_CHARS.sub(b"", f.read())
    for _, el in ET.iterparse(io.BytesIO(raw)):
      if el.tag != "LexicalEntry":
        continue
      feats = feat_dict(el)
      lemma = el.find("Lemma")
      term = feat_dict(lemma)["writtenForm"]
      pos = feats.get("partOfSpeech", "")
      unit = feats.get("lexicalUnit", "단어")
      homonym = int(feats.get("homonym_number") or 0)
      level = LEVELS.get(feats.get("vocabularyLevel"), 0)
      gloss, defn = "", ""
      for sense in el.findall("Sense"):
        if not gloss and not defn:
          for eq in sense.findall("Equivalent"):
            ef = feat_dict(eq)
            if ef.get("language") == lang_ko:
              gloss = (ef.get("lemma") or "").lstrip("#").strip()
              defn = (ef.get("definition") or "").strip()
              break
          if not defn:
            sfeats = feat_dict(sense)
            defn = (sfeats.get("definition") or "").strip()
        if collect_examples:
          for ex in sense.findall("SenseExample"):
            ex_type = None
            lines = []
            for f in ex:
              if f.get("att") == "type":
                ex_type = f.get("val")
              elif f.get("att") == "example" and f.get("val"):
                lines.append(f.get("val").strip())
            if ex_type in ("문장", "대화") and lines:
              examples.extend(lines)
      entry = DictEntry(
          el.get("val"), term, homonym, pos, unit, level, gloss, defn
      )
      by_term[term].append(entry)
      el.clear()
  for entries in by_term.values():
    entries.sort(key=lambda e: (-e.level, e.homonym))
  return by_term, examples


def pick_best(entries, tag):
  """Pick best homonym for a Kiwi tag: preferred POS first, then level."""
  if not entries:
    return None
  prefs = TAG_TO_POS.get(tag, ())
  if prefs:
    for want in prefs:
      matches = [e for e in entries if e.pos == want]
      if matches:
        return matches[0]
    if tag in ENDING_TAGS:
      matches = [e for e in entries if e.unit == "문법‧표현"]
      if matches:
        return matches[0]
  return entries[0]


def lookup_token(form, tag, index):
  """Map a single (form, base_tag) pair to a DictEntry, or None."""
  norm = normalize_jamo(form)
  candidates = []
  if tag in PREDICATE_TAGS:
    candidates.append(norm + "다")
    if tag == "VV":
      candidates.append(f"-{norm}다")  # e.g. 거리 -> -거리다
  elif tag == "EP":
    candidates.extend([f"-{norm}-", f"-{norm}"])
  elif tag in ENDING_TAGS:
    candidates.append(f"-{norm}")
    if tag == "EF":
      if norm == "예요":
        candidates.append("-에요")
      elif norm.endswith("요") and len(norm) > 1:
        candidates.append(f"-{norm[:-1]}")
      elif norm.endswith("죠") and len(norm) > 1:
        candidates.extend([f"-{norm[:-1]}지요", f"-{norm[:-1]}지"])
  elif tag in PARTICLE_TAGS:
    candidates.append(norm)
  elif tag == "XPN":
    candidates.extend([f"{norm}-", norm])
  elif tag in ("XSV", "XSA"):
    candidates.extend([f"-{norm}다", f"{norm}다", f"-{norm}"])
  elif tag in ("XSN", "XSM"):
    candidates.extend([f"-{norm}", norm])
  elif tag == "XR":
    candidates.extend([norm, norm + "하다"])
  elif tag == "IC":
    candidates.append(norm)
    if norm.endswith("요") and len(norm) > 1:
      candidates.append(norm[:-1])
  else:
    candidates.append(norm)

  for cand in candidates:
    entries = index.get(cand)
    if entries:
      if tag in PARTICLE_TAGS:
        matched = [e for e in entries if e.pos == "조사"]
        if matched:
          return matched[0]
      elif tag in ENDING_TAGS:
        matched = [
            e for e in entries if e.pos == "어미" or e.unit == "문법‧표현"
        ]
        if matched:
          return matched[0]
      else:
        return pick_best(entries, tag)
  return None


def merge_tokens(tokens, index):
  """Merge derived stems and compound endings whose combined headword exists."""
  merged = []
  i = 0
  n = len(tokens)
  while i < n:
    tok = tokens[i]
    t_tag = base_tag(tok.tag)
    if i + 1 < n:
      nxt = tokens[i + 1]
      n_tag = base_tag(nxt.tag)
      same_word = tok.word_position == nxt.word_position
      # 1. Stem + XSV/XSA -> 공부하다, 유익하다
      if (
          same_word
          and n_tag in ("XSV", "XSA")
          and t_tag in ("NNG", "NNP", "XR", "MAG", "MM", "NR")
      ):
        compound = normalize_jamo(tok.form + nxt.form) + "다"
        if compound in index:
          new_tag = "VV" if n_tag == "XSV" else "VA"
          merged.append(
              (tok.form + nxt.form, new_tag, tok.word_position, tok.start)
          )
          i += 2
          continue
      # 2. XR + XSM -> 혹독히, 간편히 (adverb)
      if same_word and t_tag == "XR" and n_tag == "XSM":
        compound = normalize_jamo(tok.form + nxt.form)
        if compound in index:
          merged.append(
              (tok.form + nxt.form, "MAG", tok.word_position, tok.start)
          )
          i += 2
          continue
      # 3. XR + XSN -> 획일적 (noun)
      if same_word and t_tag == "XR" and n_tag == "XSN":
        compound = normalize_jamo(tok.form + nxt.form)
        if compound in index:
          merged.append(
              (tok.form + nxt.form, "NNG", tok.word_position, tok.start)
          )
          i += 2
          continue
      # 4. XR/MAG + VV(거리/대) -> 멀뚱대다, 걸리적거리다
      if same_word and t_tag in ("XR", "MAG") and n_tag == "VV":
        compound = normalize_jamo(tok.form + nxt.form) + "다"
        if compound in index:
          merged.append(
              (tok.form + nxt.form, "VV", tok.word_position, tok.start)
          )
          i += 2
          continue
      # 5. EP + EF when EF alone misses -> 으시 + ㅂ시오 -> -으십시오
      if same_word and t_tag == "EP" and n_tag == "EF":
        ef_alone = "-" + normalize_jamo(nxt.form)
        joined = join_jamo(tok.form, nxt.form)
        combined = "-" + normalize_jamo(joined)
        if ef_alone not in index and combined in index:
          merged.append((joined, "EF", tok.word_position, tok.start))
          i += 2
          continue
    merged.append((tok.form, t_tag, tok.word_position, tok.start))
    i += 1
  return merged


def analyze_sentence(kiwi, sentence, index):
  """Return list of (form, tag, word_position, DictEntry | None)."""
  raw = kiwi.tokenize(sentence)
  pieces = merge_tokens(raw, index)
  out = []
  for form, tag, wp, _ in pieces:
    if tag in SKIP_TAGS:
      continue
    entry = lookup_token(form, tag, index)
    out.append((form, tag, wp, entry))
  return out


def print_breakdown(kiwi, sentence, index):
  rows = analyze_sentence(kiwi, sentence, index)
  print(f"\nSentence: {sentence}\n")
  print(f"{'Piece':14s} {'Tag':5s} {'Dict Form':12s} {'POS':8s} Meaning")
  print("-" * 80)
  for form, tag, _, entry in rows:
    if entry:
      pos = entry.pos or entry.unit
      print(
          f"{normalize_jamo(form):14s} {tag:5s} {entry.term:12s} {pos:8s}"
          f" {entry.short_meaning(44)}"
      )
    else:
      print(f"{normalize_jamo(form):14s} {tag:5s} {'(MISS)':12s}")


def run_benchmark(kiwi, index, examples, sample_size, seed=42):
  rng = random.Random(seed)
  sample = rng.sample(examples, min(sample_size, len(examples)))
  hits = collections.Counter()
  totals = collections.Counter()
  misses = collections.defaultdict(collections.Counter)

  for sent in sample:
    for form, tag, _, entry in analyze_sentence(kiwi, sent, index):
      totals[tag] += 1
      if entry is not None:
        hits[tag] += 1
      else:
        misses[tag][normalize_jamo(form)] += 1

  total_all = sum(totals.values())
  hit_all = sum(hits.values())
  print(f"Benchmark on {len(sample)} KRDict example sentences (seed={seed})")
  print(
      f"Overall: {hit_all}/{total_all} ({100.0 * hit_all / total_all:.2f}%)\n"
  )
  print(f"{'Tag':6s} {'Hits':>7s} {'Total':>7s} {'Rate':>7s}  Top misses")
  print("-" * 78)
  for tag, tot in totals.most_common():
    h = hits[tag]
    rate = 100.0 * h / tot
    top = ", ".join(f"{k}({v})" for k, v in misses[tag].most_common(6))
    print(f"{tag:6s} {h:7d} {tot:7d} {rate:6.1f}%  {top}")

  print("\nBy category:")
  cats = {
      "Stems (N*/V*/M*/IC/XR)": {
          "NNG",
          "NNP",
          "NNB",
          "NP",
          "NR",
          "VV",
          "VA",
          "VX",
          "VCP",
          "VCN",
          "MM",
          "MAG",
          "MAJ",
          "IC",
          "XR",
      },
      "Particles (JK*/JX/JC)": PARTICLE_TAGS,
      "Endings (EC/EF/EP/ETM/ETN)": ENDING_TAGS,
      "Affixes (X*)": {"XPN", "XSN", "XSV", "XSA", "XSM"},
  }
  for name, tag_set in cats.items():
    t = sum(totals[k] for k in tag_set)
    h = sum(hits[k] for k in tag_set)
    if t:
      print(f"  {name:28s}: {h:5d}/{t:5d} ({100.0 * h / t:5.1f}%)")


def main():
  parser = argparse.ArgumentParser(description=__doc__)
  parser.add_argument("--xml-dir", default=DEFAULT_XML_DIR)
  parser.add_argument("--lang", choices=("en", "fr"), default="en")
  parser.add_argument("--sentence", "-s", help="Break down one sentence")
  parser.add_argument(
      "--benchmark",
      "-b",
      type=int,
      default=0,
      help="Benchmark on N sampled KRDict example sentences",
  )
  parser.add_argument("--seed", type=int, default=42)
  args = parser.parse_args()

  from kiwipiepy import Kiwi

  kiwi = Kiwi()
  index, examples = load_krdict(
      args.xml_dir, lang=args.lang, collect_examples=args.benchmark > 0
  )
  print(f"Loaded {len(index):,} unique KRDict headwords.", file=sys.stderr)

  if args.sentence:
    print_breakdown(kiwi, args.sentence, index)
  if args.benchmark:
    run_benchmark(kiwi, index, examples, args.benchmark, seed=args.seed)
  if not args.sentence and not args.benchmark:
    print_breakdown(
        kiwi, "친구한테 김치찌개를 만들어 줬는데 너무 맛있었어요.", index
    )


if __name__ == "__main__":
  main()
