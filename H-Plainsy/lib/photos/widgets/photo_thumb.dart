import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:plainsy/theme/app_theme.dart';

/// A small, memory-friendly preview of a picked photo.
class PhotoThumb extends StatelessWidget {
  const PhotoThumb(this.file, {this.size = 56, super.key});

  final XFile file;
  final double size;

  @override
  Widget build(BuildContext context) {
    final px = (size * MediaQuery.devicePixelRatioOf(context)).round();
    final provider = _provider(file);
    return ClipRRect(
      borderRadius: BorderRadius.circular(Radii.sm + 2),
      child: SizedBox.square(
        dimension: size,
        child: Image(
          image: ResizeImage(provider, width: px),
          fit: BoxFit.cover,
          gaplessPlayback: true,
          errorBuilder: (context, _, _) => ColoredBox(
            color: context.colors.subtle,
            child: Icon(
              Icons.image_outlined,
              color: context.scheme.onSurfaceVariant,
              size: size * 0.45,
            ),
          ),
        ),
      ),
    );
  }
}

ImageProvider _provider(XFile file) =>
    kIsWeb ? NetworkImage(file.path) : FileImage(File(file.path));
