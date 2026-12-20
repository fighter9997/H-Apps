import 'package:plainsy/core/metadata/bytes.dart';
import 'package:plainsy/core/metadata/classifier.dart';
import 'package:plainsy/core/metadata/meta_models.dart';
import 'package:xml/xml.dart';

const _rdfNs = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';

/// Reads the properties of an XMP packet.
List<MetaEntry> readXmp(String packet) {
  final start = packet.indexOf('<x:xmpmeta');
  final rdfStart = packet.indexOf('<rdf:RDF');
  final from = start >= 0 ? start : rdfStart;
  if (from < 0) return _fallback(packet);
  final endTag = start >= 0 ? '</x:xmpmeta>' : '</rdf:RDF>';
  final end = packet.indexOf(endTag, from);
  final xmlText = end > 0
      ? packet.substring(from, end + endTag.length)
      : packet.substring(from);

  XmlDocument doc;
  try {
    doc = XmlDocument.parse(xmlText);
  } on Object {
    return _fallback(packet);
  }

  final out = <String, String>{};
  for (final desc in doc.findAllElements('Description', namespace: _rdfNs)) {
    for (final attr in desc.attributes) {
      final qn = attr.name.qualified;
      if (_skipAttr(qn)) continue;
      _put(out, qn, attr.value);
    }
    for (final child in desc.childElements) {
      _readProperty(out, child.name.qualified, child);
    }
  }

  return [for (final MapEntry(:key, :value) in out.entries) _entry(key, value)];
}

bool _skipAttr(String qn) =>
    qn.startsWith('xmlns') ||
    qn.startsWith('rdf:') ||
    qn == 'xml:lang' ||
    qn.startsWith('x:');

void _put(Map<String, String> out, String key, String value) {
  final v = value.trim();
  if (out.containsKey(key)) {
    out[key] = '${out[key]}; $v';
  } else {
    out[key] = v;
  }
}

/// Flattens one property element (simple, array or structure).
void _readProperty(Map<String, String> out, String key, XmlElement el) {
  final children = el.childElements.toList();
  if (children.isEmpty) {
    final resource = el.getAttribute('rdf:resource');
    _put(out, key, resource ?? el.innerText);
    for (final attr in el.attributes) {
      if (_skipAttr(attr.name.qualified) ||
          attr.name.qualified == 'rdf:resource' ||
          attr.name.qualified == 'rdf:parseType') {
        continue;
      }
      _put(out, '$key/${attr.name.qualified}', attr.value);
    }
    return;
  }

  final first = children.first;
  final local = first.name.local;
  if (first.name.prefix == 'rdf' &&
      (local == 'Seq' || local == 'Bag' || local == 'Alt')) {
    final items = first.childElements
        .where((e) => e.name.local == 'li')
        .map(_itemText)
        .where((s) => s.isNotEmpty)
        .toList();
    _put(out, key, items.join(', '));
    return;
  }

  // A structure: either rdf:Description inside, or parseType="Resource".
  final struct = first.name.local == 'Description' ? first : el;
  final parts = <String>[];
  for (final attr in struct.attributes) {
    if (_skipAttr(attr.name.qualified) ||
        attr.name.qualified == 'rdf:parseType') {
      continue;
    }
    parts.add('${attr.name.local}: ${attr.value}');
  }
  for (final c in struct.childElements) {
    if (c.name.local == 'Description') continue;
    final text = _itemText(c);
    if (text.isNotEmpty) parts.add('${c.name.local}: $text');
  }
  _put(out, key, parts.join(', '));
}

String _itemText(XmlElement li) {
  if (li.childElements.isEmpty) {
    if (li.attributes.isEmpty || li.innerText.trim().isNotEmpty) {
      return li.innerText.trim();
    }
  }
  final parts = <String>[];
  for (final attr in li.attributes) {
    if (_skipAttr(attr.name.qualified) ||
        attr.name.qualified == 'rdf:parseType') {
      continue;
    }
    parts.add('${attr.name.local}: ${attr.value}');
  }
  for (final c in li.childElements) {
    if (c.name.local == 'Description') {
      parts.add(_itemText(c));
      continue;
    }
    final t = _itemText(c);
    if (t.isNotEmpty) parts.add('${c.name.local}: $t');
  }
  return parts.where((p) => p.isNotEmpty).join(', ');
}

MetaEntry _entry(String qualified, String value) {
  final slash = qualified.lastIndexOf('/');
  final base = slash > 0 ? qualified.substring(slash + 1) : qualified;
  final colon = base.indexOf(':');
  final local = colon >= 0 ? base.substring(colon + 1) : base;
  final c = classify(
    local,
    qualified: qualified,
    source: MetaSource.xmp,
    value: value,
  );
  return MetaEntry(
    key: qualified,
    value: shorten(value),
    group: c.group,
    source: MetaSource.xmp,
    personal: c.personal,
  );
}

/// Used when the packet is not well-formed XML.
List<MetaEntry> _fallback(String packet) {
  final out = <MetaEntry>[];
  final re = RegExp(r'([A-Za-z][\w-]*:[A-Za-z][\w-]*)="([^"]*)"');
  for (final m in re.allMatches(packet)) {
    final qn = m.group(1)!;
    if (_skipAttr(qn)) continue;
    out.add(_entry(qn, m.group(2)!));
  }
  if (out.isEmpty && packet.trim().isNotEmpty) {
    out.add(
      MetaEntry(
        key: 'XMP',
        value: formatBytes(packet.length),
        group: MetaGroup.other,
        source: MetaSource.xmp,
      ),
    );
  }
  return out;
}
