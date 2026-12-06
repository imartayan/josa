#!/usr/bin/env python3
"""Build a compact offline KRDict SQLite database (EN by default) for Josa."""

import argparse
import glob
import gzip
import html
import io
import json
import os
import re
import sqlite3
import xml.etree.ElementTree as ET

DEFAULT_XML_DIR = os.path.expanduser("~/Dev/krdict/krdict-xml-20260619")
CONTROL_CHARS = re.compile(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]")
LEVELS = {"초급": 3, "중급": 2, "고급": 1}
MAX_EXAMPLES_PER_SENSE = 3
PREDICATES = ("동사", "형용사", "보조 동사", "보조 형용사")
CONJUGATION_MIN_LEVEL = 2
FINAL_L, FINAL_B, FINAL_SS = 8, 17, 20
V_A, V_AE, V_EO, V_E, V_YEO, V_O, V_WA, V_WAE, V_OE, V_U, V_WEO, V_I = (
    0,
    1,
    4,
    5,
    6,
    8,
    9,
    10,
    11,
    13,
    14,
    20,
)
EO_VOWELS = {0, 1, 3, 4, 5, 6, 7, 9, 10, 14, 15}
CONTRACTIONS = {
    (V_I, V_EO): V_YEO,
    (V_O, V_A): V_WA,
    (V_U, V_EO): V_WEO,
    (V_OE, V_EO): V_WAE,
    (V_AE, V_EO): None,
    (V_E, V_EO): None,
    (V_A, V_A): None,
    (V_EO, V_EO): None,
    (V_YEO, V_EO): None,
}

SCHEMA = """
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE entries (
  id INTEGER PRIMARY KEY,
  term TEXT NOT NULL,
  homonym INTEGER NOT NULL,
  pos TEXT NOT NULL,
  unit TEXT NOT NULL,
  level INTEGER NOT NULL,
  origin TEXT NOT NULL,
  pron TEXT NOT NULL,
  forms TEXT NOT NULL,
  en_gloss TEXT NOT NULL,
  en_defn TEXT NOT NULL,
  fr_gloss TEXT NOT NULL,
  fr_defn TEXT NOT NULL,
  senses_json TEXT NOT NULL,
  conj_json TEXT NOT NULL
);
CREATE INDEX idx_entries_term ON entries(term);
CREATE TABLE patterns (
  compact TEXT PRIMARY KEY,
  entry_id INTEGER NOT NULL
);
"""


def syllable_final(ch):
  return (ord(ch) - 0xAC00) % 28


def vowel(ch):
  return (ord(ch) - 0xAC00) // 28 % 21


def add_final(ch, final):
  if not "가" <= ch <= "힣" or syllable_final(ch):
    return None
  return chr(ord(ch) + final)


def contract_eo(stem, eo_form):
  if eo_form[:-1] != stem or not add_final(stem[-1], FINAL_SS):
    return None
  key = (vowel(stem[-1]), vowel(eo_form[-1]))
  if key not in CONTRACTIONS or (key == (V_I, V_EO) and len(stem) == 1):
    return None
  new = CONTRACTIONS[key]
  if new is None:
    return stem
  return stem[:-1] + chr(ord(stem[-1]) + (new - key[0]) * 28)


def plausible_form(form, stem):
  if len(stem) < 2:
    return True
  if not form.startswith(stem[:-2]) or len(form) < len(stem) - 1:
    return False
  before = form[len(stem) - 2]
  return before == stem[-2] or (
      stem[-1] == "르" and before == add_final(stem[-2], FINAL_L)
  )


def conjugation_stems(term, raw_forms):
  stem = term[:-1]
  eo = short = eu = None
  for form, contracted in raw_forms:
    if not plausible_form(form, stem):
      continue
    if form.endswith("니") and not form.endswith("니다"):
      eu = form[:-1]
    elif (
        len(form) <= len(stem) + 1
        and add_final(form[-1], FINAL_SS)
        and vowel(form[-1]) in EO_VOWELS
    ):
      eo = form
      short = next((c for c in contracted if add_final(c[-1], FINAL_SS)), None)
  return (eo, short, eu) if eo and eu else None


def basic_conjugations(term, eo, short, eu):
  stem = term[:-1]
  if eo.endswith("하여"):
    eo, short = eo[:-2] + "해", None
  elif contracted := contract_eo(stem, eo):
    eo, short = contracted, eo

  def variants(build):
    return build(eo) + (f" ({build(short)})" if short else "")

  last = stem[-1]
  if syllable_final(last) in (0, FINAL_L):
    formal = (
        stem[:-1] + chr(ord(last) - syllable_final(last) + FINAL_B) + "니다"
    )
  else:
    formal = stem + "습니다"
  return [
      ["Polite present", variants(lambda f: f + "요")],
      [
          "Polite past",
          variants(lambda f: f[:-1] + add_final(f[-1], FINAL_SS) + "어요"),
      ],
      ["Polite future", eu[:-1] + add_final(eu[-1], FINAL_L) + " 거예요"],
      ["Formal", formal],
  ]


def clean_val(val):
  return html.unescape(val).strip() if val else ""


def feat_dict(el):
  return {f.get("att"): clean_val(f.get("val")) for f in el.findall("feat")}


def parse_entry(el, with_fr=False):
  xml_id = clean_val(el.get("val"))
  feats = feat_dict(el)
  lemma = el.find("Lemma")
  term = feat_dict(lemma)["writtenForm"]
  homonym = int(feats.get("homonym_number") or 0)
  pos = feats.get("partOfSpeech", "")
  unit = feats.get("lexicalUnit", "단어")
  level = LEVELS.get(feats.get("vocabularyLevel"), 0)
  origin = re.sub(
      r"(?<=[^\x00-\x7f]) | (?=[^\x00-\x7f])", "", feats.get("origin", "")
  )

  prons, forms, raw_forms = [], [], []
  for wf in el.findall("WordForm"):
    f = feat_dict(wf)
    if f.get("type") == "발음" and f.get("pronunciation"):
      prons.append(f["pronunciation"])
    elif f.get("writtenForm"):
      short = [
          feat_dict(r).get("writtenForm")
          for r in wf
          if feat_dict(r).get("writtenForm")
      ]
      raw_forms.append((f["writtenForm"], short))
      label = f["writtenForm"]
      if short:
        label += f" ({', '.join(short)})"
      forms.append(label)

  senses = []
  en_gloss = en_defn = fr_gloss = fr_defn = ""
  for s_el in el.findall("Sense"):
    sfeats = s_el.findall("feat")
    ko_def = "".join(
        clean_val(f.get("val")) for f in sfeats if f.get("att") == "definition"
    ).strip()
    patterns = [
        clean_val(f.get("val"))
        for f in sfeats
        if f.get("att") == "syntacticPattern" and f.get("val")
    ]
    eg = ed = fg = fd = ""
    for eq in s_el.findall("Equivalent"):
      ef = feat_dict(eq)
      lang = ef.get("language")
      if lang == "영어":
        eg = (ef.get("lemma") or "").lstrip("#").strip()
        ed = (ef.get("definition") or "").strip()
      elif with_fr and lang == "프랑스어":
        fg = (ef.get("lemma") or "").lstrip("#").strip()
        fd = (ef.get("definition") or "").strip()
    if not en_gloss and not en_defn and (eg or ed):
      en_gloss, en_defn = eg, ed
    if with_fr and not fr_gloss and not fr_defn and (fg or fd):
      fr_gloss, fr_defn = fg, fd

    examples = []
    for ex in s_el.findall("SenseExample"):
      lines = [
          clean_val(f.get("val"))
          for f in ex
          if f.get("att") == "example" and f.get("val")
      ]
      if lines:
        examples.append(" / ".join(lines[:2]))
      if len(examples) >= MAX_EXAMPLES_PER_SENSE:
        break

    raw_rels = []
    for rel in s_el.findall("SenseRelation"):
      rf = feat_dict(rel)
      rel_type = rf.get("type", "")
      rel_lemma = rf.get("lemma", "")
      rel_id = rf.get("id", "")
      rel_hom = int(rf.get("homonymNumber") or 0)
      if rel_type and (rel_id or rel_lemma):
        raw_rels.append((rel_type, rel_lemma, rel_id, rel_hom))

    sense_obj = {}
    if eg:
      sense_obj["eg"] = eg
    if ed:
      sense_obj["ed"] = ed
    if fg:
      sense_obj["fg"] = fg
    if fd:
      sense_obj["fd"] = fd
    if ko_def:
      sense_obj["ko"] = ko_def
    if patterns:
      sense_obj["p"] = patterns
    if examples:
      sense_obj["ex"] = examples
    if raw_rels:
      sense_obj["_rel"] = raw_rels
    senses.append(sense_obj)

  return (
      xml_id,
      (
          term,
          homonym,
          pos,
          unit,
          level,
          origin,
          " / ".join(prons),
          " · ".join(forms),
          en_gloss,
          en_defn,
          fr_gloss,
          fr_defn,
      ),
      senses,
      raw_forms,
  )


def build_db(xml_dir, db_path, gzip_path=None, with_fr=False):
  paths = sorted(glob.glob(os.path.join(xml_dir, "*.xml")))
  if not paths:
    raise FileNotFoundError(f"No .xml files in {xml_dir}")
  os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
  if os.path.exists(db_path):
    os.remove(db_path)

  conn = sqlite3.connect(db_path)
  conn.execute("PRAGMA page_size = 4096")
  conn.execute("PRAGMA journal_mode = OFF")
  conn.execute("PRAGMA synchronous = OFF")
  conn.executescript(SCHEMA)

  parsed = []
  created = ""
  for path in paths:
    with open(path, "rb") as f:
      raw = CONTROL_CHARS.sub(b"", f.read())
    for _, el in ET.iterparse(io.BytesIO(raw)):
      if el.tag == "LexicalEntry":
        parsed.append(parse_entry(el, with_fr=with_fr))
        el.clear()
      elif el.tag == "GlobalInformation":
        created = feat_dict(el).get("creationDate", "")

  # Map KRDict XML entry IDs and (term, homonym) to SQLite row IDs (1-based).
  # Proverbs/idioms can reuse their parent headword's XML val, so match
  # (val, term) first.
  xml_id_term_to_db = {}
  xml_id_to_db = {}
  term_hom_to_db = {}
  db_id_to_term = {}
  for db_id, (xml_id, row, _, _) in enumerate(parsed, 1):
    term, homonym, unit = row[0], row[1], row[3]
    if xml_id:
      xml_id_term_to_db.setdefault((xml_id, term), db_id)
      if unit == "단어":
        xml_id_to_db.setdefault(xml_id, db_id)
    term_hom_to_db.setdefault((term, homonym), db_id)
    db_id_to_term[db_id] = term

  # Collect reusable predicate stems (so compounds like 가입되다 borrow 되다).
  stems = {}
  for _, row, _, raw_forms in parsed:
    term, pos = row[0], row[2]
    if pos in PREDICATES and (found := conjugation_stems(term, raw_forms)):
      stems.setdefault(term, found)

  rows = []
  conj_count = 0
  rel_count = 0
  for db_id, (_, row, senses, raw_forms) in enumerate(parsed, 1):
    for sense in senses:
      raw_rels = sense.pop("_rel", None)
      if not raw_rels:
        continue
      resolved = []
      seen = set()
      for rel_type, rel_lemma, rel_id, rel_hom in raw_rels:
        target_id = xml_id_term_to_db.get((rel_id, rel_lemma))
        if target_id is None and rel_lemma:
          target_id = term_hom_to_db.get((rel_lemma, rel_hom))
        if target_id is None and not rel_lemma:
          target_id = xml_id_to_db.get(rel_id)
        if (
            target_id is None
            or target_id == db_id
            or (rel_type, target_id) in seen
        ):
          continue
        seen.add((rel_type, target_id))
        resolved.append([rel_type, db_id_to_term[target_id], target_id])
      if resolved:
        sense["r"] = resolved
        rel_count += len(resolved)

    senses_json = json.dumps(senses, ensure_ascii=False, separators=(",", ":"))
    term, pos, level = row[0], row[2], row[4]
    conj_json = ""
    if (
        level >= CONJUGATION_MIN_LEVEL
        and pos in PREDICATES
        and term.endswith("다")
        and all("가" <= c <= "힣" for c in term)
    ):
      found = conjugation_stems(term, raw_forms)
      for i in range(1, len(term) - 1):
        if found:
          break
        if base := stems.get(term[i:]):
          found = tuple(term[:i] + s if s else None for s in base)
      if (
          found
          and add_final(found[2][-1], FINAL_L)
          and add_final(found[0][-1], FINAL_SS)
      ):
        conj_json = json.dumps(
            basic_conjugations(term, *found),
            ensure_ascii=False,
            separators=(",", ":"),
        )
        conj_count += 1
    rows.append((db_id, *row, senses_json, conj_json))

  conn.executemany(
      "INSERT INTO entries"
      " (id,term,homonym,pos,unit,level,origin,pron,forms,"
      "  en_gloss,en_defn,fr_gloss,fr_defn,senses_json,conj_json)"
      " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      rows,
  )
  conn.execute(
      "INSERT OR IGNORE INTO patterns (compact, entry_id)"
      " SELECT REPLACE(term, ' ', ''), id FROM entries"
      " WHERE unit = '문법‧표현' AND term LIKE '% %'"
  )
  conn.execute("INSERT INTO meta VALUES ('created', ?)", (created,))
  conn.execute("INSERT INTO meta VALUES ('count', ?)", (str(len(rows)),))
  conn.execute(
      "INSERT INTO meta VALUES ('has_fr', ?)", ("1" if with_fr else "0",)
  )
  conn.execute("INSERT INTO meta VALUES ('schema_version', '1')")
  conn.commit()
  conn.execute("VACUUM")
  conn.close()

  raw_mb = os.path.getsize(db_path) / (1024 * 1024)
  print(
      f"Built {db_path}: {len(rows):,} entries ({conj_count:,} conjugation"
      f" tables, {rel_count:,} relations), {raw_mb:.1f} MB"
  )

  if gzip_path:
    os.makedirs(os.path.dirname(os.path.abspath(gzip_path)), exist_ok=True)
    with open(db_path, "rb") as src, gzip.open(gzip_path, "wb", 9) as dst:
      while chunk := src.read(1 << 16):
        dst.write(chunk)
    gz_mb = os.path.getsize(gzip_path) / (1024 * 1024)
    print(f"Compressed {gzip_path}: {gz_mb:.1f} MB")


def main():
  parser = argparse.ArgumentParser(description=__doc__)
  parser.add_argument("--xml-dir", default=DEFAULT_XML_DIR)
  parser.add_argument(
      "--out", default="app/src/main/assets/krdict.db", help="SQLite DB path"
  )
  parser.add_argument("--gzip", help="Optional gzipped copy for web assets")
  parser.add_argument(
      "--with-fr", action="store_true", help="Include French translations"
  )
  args = parser.parse_args()
  build_db(args.xml_dir, args.out, args.gzip, with_fr=args.with_fr)


if __name__ == "__main__":
  main()
