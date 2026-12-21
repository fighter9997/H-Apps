Caption copies of fonts from ../fonts. All are licensed under the SIL Open Font License, Version 1.1 (full text in ../fonts/OFL.txt).

HClipCairo-*.ttf: modified from Cairo (Copyright 2009 The Cairo Project Authors).
HClipSans-*.ttf: modified from IBM Plex Sans Arabic (Copyright 2017 IBM Corp., Reserved Font Name "Plex"); renamed as the OFL asks.
NotoKufiArabic_800ExtraBold.ttf: unmodified (Copyright 2022 The Noto Project Authors).

The only change is extra cmap entries for the Arabic presentation-form code points, pointing at glyphs the fonts already contain, made by tools/add_presentation_forms.py so the libass bundled with ffmpeg can draw them.
