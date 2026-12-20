import 'package:plainsy/app/page_colors_stub.dart'
    if (dart.library.js_interop) 'package:plainsy/app/page_colors_web.dart'
    as impl;

/// In the browser, paints the page behind the app (and the address and
/// status bar area that takes its colour) to match the app's own
/// background, so light mode never shows a dark band at the top.
/// Does nothing in the phone apps.
void syncPageColors(int argb) => impl.syncPageColors(argb);
