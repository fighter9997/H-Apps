import Flutter
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    guard let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "PlainsyMaps") else {
      return
    }
    // Same channel name as the Android activity; iOS only answers openMap.
    let channel = FlutterMethodChannel(
      name: "plainsy/incoming", binaryMessenger: registrar.messenger())
    channel.setMethodCallHandler { call, result in
      guard call.method == "openMap" else {
        result(FlutterMethodNotImplemented)
        return
      }
      guard let args = call.arguments as? [String: Any],
        let lat = args["lat"] as? Double, let lon = args["lon"] as? Double,
        lat.isFinite, lon.isFinite
      else {
        result(false)
        return
      }
      let ll = String(format: "%.6f,%.6f", lat, lon)
      guard let url = URL(string: "https://maps.apple.com/?ll=\(ll)&q=\(ll)") else {
        result(false)
        return
      }
      UIApplication.shared.open(url, options: [:]) { ok in result(ok) }
    }
  }
}
