"""Give Arabic fonts the Unicode presentation-form code points.

The libass inside the bundled ffmpeg shapes Arabic the simple way: FriBidi turns
each letter into its presentation form (U+FB50-U+FDFF, U+FE70-U+FEFF) and libass
then looks that code point up in the font. Modern fonts such as Cairo and
IBM Plex Sans Arabic draw those forms through OpenType features instead and leave
the code points unmapped, so captions show empty boxes. This script reads each
font's own isol/init/medi/fina and ligature lookups and maps the presentation-form
code points to the glyphs the font already has. No glyph is drawn or changed.

usage: python3 add_presentation_forms.py in.ttf out.ttf ["New Family Name"]

The OFL asks a changed font to drop any Reserved Font Name, so the caption copies
are saved under their own family name ("H Clip ...").
"""
import re
import sys
import unicodedata
from fontTools.ttLib import TTFont

FORMS = {"<isolated>": "isol", "<final>": "fina", "<initial>": "init", "<medial>": "medi"}


def lookups(font, tags):
    gsub = font["GSUB"].table if "GSUB" in font else None
    if not gsub or not gsub.FeatureList:
        return []
    idx = set()
    for rec in gsub.FeatureList.FeatureRecord:
        if rec.FeatureTag in tags:
            idx.update(rec.Feature.LookupListIndex)
    out = []
    for i in sorted(idx):
        lk = gsub.LookupList.Lookup[i]
        for st in lk.SubTable:
            t = lk.LookupType
            if t == 7:
                t = st.ExtSubTable.LookupType
                st = st.ExtSubTable
            out.append((t, st))
    return out


def single_map(font, tag):
    m = {}
    for t, st in lookups(font, {tag}):
        if t == 1:
            for a, b in st.mapping.items():
                m.setdefault(a, b)
    return m


def ligatures(font):
    m = {}
    for t, st in lookups(font, {"rlig", "liga", "calt", "ccmp"}):
        if t == 4:
            for first, ligs in st.ligatures.items():
                for lg in ligs:
                    m.setdefault(tuple([first] + list(lg.Component)), lg.LigGlyph)
    return m


def rename(font, family):
    full = family
    ps = re.sub(r"[^A-Za-z0-9-]", "", family.replace(" ", "-"))
    for rec in font["name"].names:
        if rec.nameID in (1, 4, 16):
            rec.string = full if rec.nameID != 16 else full
        elif rec.nameID == 6:
            rec.string = ps
        elif rec.nameID == 3:
            rec.string = ps + "-hclip"
        elif rec.nameID == 17:
            rec.string = "Regular"
        elif rec.nameID == 2:
            rec.string = "Regular"


def main(src, dst, family=None):
    font = TTFont(src)
    cmap = font.getBestCmap()
    maps = {tag: single_map(font, tag) for tag in FORMS.values()}
    ligs = ligatures(font)
    added, missing = 0, []

    def form_glyph(ch, tag):
        g = cmap.get(ord(ch))
        if g is None:
            return None
        return maps[tag].get(g, g if tag == "isol" else None)

    new = {}
    for cp in list(range(0xFB50, 0xFE00)) + list(range(0xFE70, 0xFF00)):
        if cp in cmap:
            continue
        d = unicodedata.decomposition(chr(cp)).split()
        if not d or d[0] not in FORMS:
            continue
        tag = FORMS[d[0]]
        base = [chr(int(x, 16)) for x in d[1:]]
        glyph = None
        if len(base) == 1:
            glyph = form_glyph(base[0], tag)
            if glyph is None and tag in ("fina", "medi", "init"):
                glyph = None
        elif len(base) == 2:
            # lam-alef and friends: try the forms the font ligates
            first_tags = ["init", "isol"] if tag == "isol" else ["medi", "init", "isol"]
            for ft in first_tags:
                a = form_glyph(base[0], ft) or cmap.get(ord(base[0]))
                for st in ("fina", "isol"):
                    b = form_glyph(base[1], st) or cmap.get(ord(base[1]))
                    if a and b and (a, b) in ligs:
                        glyph = ligs[(a, b)]
                        break
                if glyph:
                    break
        else:
            continue
        if glyph is None:
            if all(ord(c) in cmap for c in base) and len(base) <= 2 and 0x0600 <= ord(base[0]) <= 0x06FF:
                missing.append(cp)
            continue
        new[cp] = glyph

    for table in font["cmap"].tables:
        if table.isUnicode():
            table.cmap.update(new)
            added += 0
    added = len(new)
    if family:
        rename(font, family)
    font.save(dst)
    print(f"{src}: added {added} presentation forms, unresolved {len(missing)}"
          + (" " + " ".join(f"{c:04X}" for c in missing[:20]) if missing else ""))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
