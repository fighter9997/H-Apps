import 'package:plainsy/core/metadata/meta_models.dart';

/// Decides which group an entry belongs to and whether it is personal.
///
/// [name] is the bare tag name, without any IFD or namespace prefix.
/// [qualified] may hold a namespace prefix such as `photoshop:City`.
({MetaGroup group, bool personal}) classify(
  String name, {
  String qualified = '',
  MetaSource source = MetaSource.exif,
  String value = '',
}) {
  final n = name.toLowerCase();
  final q = qualified.toLowerCase();

  if (source == MetaSource.c2pa) {
    return (group: MetaGroup.contentOrigin, personal: false);
  }

  // Location.
  if (n.startsWith('gps') ||
      _locationNames.contains(n) ||
      q.startsWith('iptc4xmpext:location') ||
      q.startsWith('iptc4xmpcore:location')) {
    return (group: MetaGroup.location, personal: true);
  }

  final personal = _isPersonal(n, q, value);

  // Identifiers that can link copies of the same file together.
  if (_documentIdNames.contains(n)) {
    return (group: MetaGroup.documentIds, personal: true);
  }

  // Edit history and software.
  if (_editNames.contains(n) ||
      q.startsWith('xmpmm:') ||
      n.contains('history') ||
      n.startsWith('derivedfrom')) {
    return (group: MetaGroup.editHistory, personal: personal);
  }

  // Date and time.
  if (n.contains('datetime') ||
      n.contains('date') && !n.contains('update') ||
      n.startsWith('offsettime') ||
      n.startsWith('subsectime') ||
      n.contains('timecreated') ||
      n == 'creation time' ||
      n == 'last modified' ||
      n.contains('digitalcreationtime')) {
    return (group: MetaGroup.dateTime, personal: personal);
  }

  // Camera and lens.
  if (_cameraNames.contains(n) ||
      n.startsWith('lens') ||
      n.contains('serialnumber') ||
      source == MetaSource.makerNote ||
      q.startsWith('aux:') ||
      n.startsWith('makernote')) {
    return (group: MetaGroup.camera, personal: personal);
  }

  return (group: MetaGroup.other, personal: personal);
}

bool _isPersonal(String n, String q, String value) {
  if (n.contains('serial') ||
      n.contains('owner') ||
      n.contains('uniqueid') ||
      n.contains('author') ||
      n.contains('artist') ||
      n.contains('creator') && !n.contains('creatortool') ||
      n.contains('copyright') ||
      n.contains('contact') ||
      n.contains('by-line') ||
      n.contains('writer') ||
      n.contains('comment') ||
      n.contains('description') ||
      n.contains('caption') ||
      n.contains('keywords') ||
      n.contains('subject') && n != 'subjectarea' && n != 'subjectdistance' ||
      n.contains('title') && n != 'by-line title' ||
      n == 'credit' ||
      n == 'rights' ||
      n == 'usercomment' ||
      n == 'hostcomputer' ||
      n == 'model' ||
      n == 'makernote' ||
      n == 'cameraownername' ||
      n == 'person' ||
      n.contains('personinimage') ||
      n.contains('regionlist') ||
      n == 'parameters' ||
      n == 'prompt' ||
      n == 'workflow' ||
      q.startsWith('mwg-rs:')) {
    return true;
  }
  return false;
}

const _locationNames = {
  'city',
  'state',
  'country',
  'countrycode',
  'country name',
  'country code',
  'province-state',
  'sub-location',
  'sublocation',
  'location',
  'locationcreated',
  'locationshown',
  'worldregion',
  'latitude',
  'longitude',
  'altitude',
};

const _editNames = {
  'software',
  'processingsoftware',
  'creatortool',
  'originating program',
  'program version',
  'derivedfrom',
  'history',
  'photoshop data',
  'xmp extension',
  'nativedigest',
  'actions',
};

const _documentIdNames = {
  'imageuniqueid',
  'documentid',
  'instanceid',
  'originaldocumentid',
  'preservedfilename',
  'imageid',
  'uniqueid',
};

const _cameraNames = {
  'make',
  'model',
  'hostcomputer',
  'fnumber',
  'exposuretime',
  'isospeedratings',
  'photographicsensitivity',
  'iso',
  'focallength',
  'focallengthin35mmfilm',
  'aperturevalue',
  'maxaperturevalue',
  'shutterspeedvalue',
  'brightnessvalue',
  'exposurebiasvalue',
  'exposurecompensation',
  'meteringmode',
  'flash',
  'whitebalance',
  'exposuremode',
  'exposureprogram',
  'sensingmethod',
  'scenetype',
  'subjectarea',
  'subjectdistance',
  'subjectdistancerange',
  'digitalzoomratio',
  'scenecapturetype',
  'contrast',
  'saturation',
  'sharpness',
  'gaincontrol',
  'lightsource',
  'compositeimage',
  'sourceimagenumberofcompositeimage',
  'sourceexposuretimesofcompositeimage',
  'cameraownername',
  'bodyserialnumber',
  'firmware',
  'flashcompensation',
  'focalplanexresolution',
  'focalplaneyresolution',
  'focalplaneresolutionunit',
  'customrendered',
  'sensitivitytype',
  'recommendedexposureindex',
};
