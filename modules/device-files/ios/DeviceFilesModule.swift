import ExpoModulesCore
import Photos
import PhotosUI
import UIKit
import UniformTypeIdentifiers

private let kBookmarksKey = "aiuo.device_files.bookmarks.v1"
private let kDefaultMaxReadBytes = 512 * 1024
private let kDefaultMaxEntries = 200
private let kMaxAttachmentBytes = 12 * 1024 * 1024
private let kMaxTextAttachmentBytes = 256 * 1024
private let kSupportedDirectImageMimes: Set<String> = ["image/jpeg", "image/png", "image/gif", "image/webp"]

private struct StoredFolder: Codable {
  let id: String
  let name: String
  let bookmarkBase64: String
}

private final class FolderPickerDelegate: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
  private var onFinish: ((URL?) -> Void)?

  init(onFinish: @escaping (URL?) -> Void) {
    self.onFinish = onFinish
  }

  func cancel() {
    complete(with: nil)
  }

  private func complete(with url: URL?) {
    guard let callback = onFinish else { return }
    onFinish = nil
    callback(url)
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    complete(with: urls.first)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    complete(with: nil)
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    complete(with: nil)
  }
}

private final class PhotoPickerDelegate: NSObject, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
  private var onFinish: ((PHPickerResult?) -> Void)?

  init(onFinish: @escaping (PHPickerResult?) -> Void) {
    self.onFinish = onFinish
  }

  func cancel() {
    complete(with: nil)
  }

  private func complete(with result: PHPickerResult?) {
    guard let callback = onFinish else { return }
    onFinish = nil
    callback(result)
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    complete(with: results.first)
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    complete(with: nil)
  }
}

public class DeviceFilesModule: Module {
  private var activePickerDelegate: FolderPickerDelegate?
  private var activePhotoPickerDelegate: PhotoPickerDelegate?

  private func documentsURL() -> URL {
    let url = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
    try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    return url.standardizedFileURL
  }

  private func loadFolders() -> [StoredFolder] {
    guard let data = UserDefaults.standard.data(forKey: kBookmarksKey),
          let decoded = try? JSONDecoder().decode([StoredFolder].self, from: data) else {
      return []
    }
    return decoded
  }

  private func saveFolders(_ folders: [StoredFolder]) {
    if let encoded = try? JSONEncoder().encode(folders) {
      UserDefaults.standard.set(encoded, forKey: kBookmarksKey)
    }
  }

  private func resolveBookmark(_ folder: StoredFolder) -> URL? {
    guard let data = Data(base64Encoded: folder.bookmarkBase64) else { return nil }
    var stale = false
    guard let url = try? URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale) else {
      return nil
    }
    if stale {
      let granted = url.startAccessingSecurityScopedResource()
      defer { if granted { url.stopAccessingSecurityScopedResource() } }
      if let refreshed = try? url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil) {
        var all = loadFolders()
        if let idx = all.firstIndex(where: { $0.id == folder.id }) {
          all[idx] = StoredFolder(id: folder.id, name: folder.name, bookmarkBase64: refreshed.base64EncodedString())
          saveFolders(all)
        }
      }
    }
    return url.standardizedFileURL
  }

  private func isInside(child: URL, parent: URL) -> Bool {
    let c = child.standardizedFileURL.path
    let p = parent.standardizedFileURL.path
    return c == p || c.hasPrefix(p.hasSuffix("/") ? p : p + "/")
  }

  /// Resolve a path strictly within AIUO's Documents/ container or a user-authorized security-scoped folder.
  private func withAuthorizedURL<T>(_ rawPath: String, _ work: (URL) throws -> T) throws -> T {
    let trimmed = rawPath.trimmingCharacters(in: .whitespacesAndNewlines)
    let lower = trimmed.lowercased()
    let docs = documentsURL()

    // 1. device://Documents/...
    if lower == "device://documents" || lower == "device://documents/" {
      return try work(docs)
    }
    if lower.hasPrefix("device://documents/") {
      let rel = String(trimmed.dropFirst("device://documents/".count))
      let target = docs.appendingPathComponent(rel).standardizedFileURL
      guard isInside(child: target, parent: docs) else {
        throw NSError(domain: "AiuoDeviceFiles", code: 1, userInfo: [NSLocalizedDescriptionKey: "Path escapes Documents directory"])
      }
      return try work(target)
    }

    // 2. device://folder/<id>/...
    if lower.hasPrefix("device://folder/") {
      let rest = String(trimmed.dropFirst("device://folder/".count))
      let parts = rest.split(separator: "/", maxSplits: 1, omittingEmptySubsequences: false)
      let folderId = String(parts[0])
      let rel = parts.count > 1 ? String(parts[1]) : ""
      guard let stored = loadFolders().first(where: { $0.id == folderId }),
            let root = resolveBookmark(stored) else {
        throw NSError(domain: "AiuoDeviceFiles", code: 2, userInfo: [NSLocalizedDescriptionKey: "Authorized folder not found: \(folderId)"])
      }
      let granted = root.startAccessingSecurityScopedResource()
      defer { if granted { root.stopAccessingSecurityScopedResource() } }
      let target = rel.isEmpty ? root : root.appendingPathComponent(rel).standardizedFileURL
      guard isInside(child: target, parent: root) else {
        throw NSError(domain: "AiuoDeviceFiles", code: 1, userInfo: [NSLocalizedDescriptionKey: "Path escapes authorized folder"])
      }
      return try work(target)
    }

    // 3. Absolute path inside Documents/ or any authorized bookmark folder.
    if trimmed.hasPrefix("/") {
      let target = URL(fileURLWithPath: trimmed).standardizedFileURL
      if isInside(child: target, parent: docs) {
        return try work(target)
      }
      for stored in loadFolders() {
        guard let root = resolveBookmark(stored) else { continue }
        if isInside(child: target, parent: root) {
          let granted = root.startAccessingSecurityScopedResource()
          defer { if granted { root.stopAccessingSecurityScopedResource() } }
          return try work(target)
        }
      }
      throw NSError(
        domain: "AiuoDeviceFiles",
        code: 3,
        userInfo: [NSLocalizedDescriptionKey: "Path is outside AIUO Documents and user-authorized folders. Authorize the folder in Settings first."],
      )
    }

    // 4. Relative path defaults to Documents/
    let target = docs.appendingPathComponent(trimmed).standardizedFileURL
    guard isInside(child: target, parent: docs) else {
      throw NSError(domain: "AiuoDeviceFiles", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid relative path"])
    }
    return try work(target)
  }

  private func isBinary(_ data: Data) -> Bool {
    let sample = data.prefix(4096)
    return sample.contains(0)
  }

  private func topViewController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let activeScenes = scenes.filter { $0.activationState == .foregroundActive }
    let orderedScenes = activeScenes.isEmpty ? scenes : activeScenes
    let windows = orderedScenes.flatMap { $0.windows }
    guard let rootVC = (
      windows.first(where: { $0.isKeyWindow }) ??
      windows.first(where: { !$0.isHidden && $0.rootViewController != nil })
    )?.rootViewController else {
      return nil
    }
    var topVC = rootVC
    while let presented = topVC.presentedViewController, !presented.isBeingDismissed {
      topVC = presented
    }
    return topVC
  }

  private func normalizedImageMime(_ rawMime: String?, fallbackData: Data) -> String {
    if let mime = rawMime?.lowercased() {
      if mime == "image/jpg" { return "image/jpeg" }
      if mime.hasPrefix("image/") { return mime }
    }
    let bytes = [UInt8](fallbackData.prefix(12))
    if bytes.count >= 4 && bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47 {
      return "image/png"
    }
    if bytes.count >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
      return "image/jpeg"
    }
    if bytes.count >= 4 && bytes[0] == 0x47 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x38 {
      return "image/gif"
    }
    if bytes.count >= 12 &&
      bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x46 &&
      bytes[8] == 0x57 && bytes[9] == 0x45 && bytes[10] == 0x42 && bytes[11] == 0x50 {
      return "image/webp"
    }
    return "image/jpeg"
  }

  private func normalizedImageFileName(suggestedName: String?, fallbackURL: URL?, mimeType: String) -> String {
    let ext: String
    switch mimeType.lowercased() {
    case "image/png": ext = "png"
    case "image/gif": ext = "gif"
    case "image/webp": ext = "webp"
    default: ext = "jpg"
    }
    let candidate = suggestedName?.trimmingCharacters(in: .whitespacesAndNewlines)
    let rawBase = (candidate?.isEmpty == false ? candidate : nil)
      ?? fallbackURL?.deletingPathExtension().lastPathComponent
    let cleanBase: String
    if let rawBase = rawBase, !rawBase.isEmpty {
      let stripped = URL(fileURLWithPath: rawBase).deletingPathExtension().lastPathComponent
      cleanBase = stripped.isEmpty ? "photo" : stripped
    } else {
      cleanBase = "photo"
    }
    return "\(cleanBase).\(ext)"
  }

  private func jpegDataNormalized(_ image: UIImage, quality: CGFloat = 0.88) -> Data? {
    if image.imageOrientation == .up {
      return image.jpegData(compressionQuality: quality)
    }
    let format = UIGraphicsImageRendererFormat()
    format.scale = image.scale
    let renderer = UIGraphicsImageRenderer(size: image.size, format: format)
    let normalized = renderer.image { _ in
      image.draw(in: CGRect(origin: .zero, size: image.size))
    }
    return normalized.jpegData(compressionQuality: quality)
  }

  private func resolvePickedImageData(
    rawData: Data,
    rawMime: String?,
    suggestedName: String?,
    fallbackURL: URL?,
    promise: Promise
  ) {
    var finalData = rawData
    var finalMime = self.normalizedImageMime(rawMime, fallbackData: rawData)
    if !kSupportedDirectImageMimes.contains(finalMime),
       let image = UIImage(data: rawData),
       let jpeg = self.jpegDataNormalized(image) {
      finalData = jpeg
      finalMime = "image/jpeg"
    }
    if finalData.count > kMaxAttachmentBytes {
      promise.resolve(["ok": false, "error": "File exceeds 12 MB limit"])
      return
    }
    let name = self.normalizedImageFileName(suggestedName: suggestedName, fallbackURL: fallbackURL, mimeType: finalMime)
    promise.resolve([
      "ok": true,
      "kind": "image",
      "name": name,
      "mimeType": finalMime,
      "size": finalData.count,
      "base64": finalData.base64EncodedString(),
    ])
  }

  private func loadPickedPhoto(_ result: PHPickerResult, promise: Promise) {
    let provider = result.itemProvider
    let suggestedName = provider.suggestedName
    let preferredTypes: [UTType] = [.png, .jpeg, .webP, .gif]
    let targetType = preferredTypes.first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) }) ?? .image

    let fallbackLoadUIImage: () -> Void = {
      guard provider.canLoadObject(ofClass: UIImage.self) else {
        promise.resolve(["ok": false, "error": "Could not load selected image"])
        return
      }
      provider.loadObject(ofClass: UIImage.self) { object, error in
        guard let image = object as? UIImage, let jpeg = self.jpegDataNormalized(image) else {
          promise.resolve(["ok": false, "error": error?.localizedDescription ?? "Could not decode selected image"])
          return
        }
        self.resolvePickedImageData(
          rawData: jpeg,
          rawMime: "image/jpeg",
          suggestedName: suggestedName,
          fallbackURL: nil,
          promise: promise
        )
      }
    }

    if provider.hasItemConformingToTypeIdentifier(targetType.identifier) {
      provider.loadFileRepresentation(forTypeIdentifier: targetType.identifier) { url, error in
        guard let url = url, let data = try? Data(contentsOf: url), !data.isEmpty else {
          fallbackLoadUIImage()
          return
        }
        let uti = UTType(filenameExtension: url.pathExtension) ?? targetType
        self.resolvePickedImageData(
          rawData: data,
          rawMime: uti.preferredMIMEType,
          suggestedName: suggestedName,
          fallbackURL: url,
          promise: promise
        )
      }
    } else {
      fallbackLoadUIImage()
    }
  }

  public func definition() -> ModuleDefinition {
    Name("AiuoDeviceFiles")

    AsyncFunction("getStatus") { () -> [String: Any] in
      let docs = self.documentsURL().path
      var folders: [[String: Any]] = [
        ["id": "documents", "name": "AIUO (Files App)", "path": docs],
      ]
      for stored in self.loadFolders() {
        if let url = self.resolveBookmark(stored) {
          folders.append(["id": stored.id, "name": stored.name, "path": url.path])
        }
      }
      return [
        "platform": "ios",
        "documentsPath": docs,
        "externalStoragePath": "",
        "allFilesGranted": false,
        "authorizedFolders": folders,
      ]
    }

    AsyncFunction("requestAllFilesPermission") { () -> Bool in
      return false
    }

    AsyncFunction("pickFolder") { (promise: Promise) in
      DispatchQueue.main.async {
        guard let topVC = self.topViewController() else {
          promise.resolve(["ok": false, "error": "Unable to present folder picker"])
          return
        }
        self.activePickerDelegate?.cancel()
        self.activePickerDelegate = nil
        self.activePhotoPickerDelegate?.cancel()
        self.activePhotoPickerDelegate = nil

        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [UTType.folder], asCopy: false)
        picker.allowsMultipleSelection = false
        let delegate = FolderPickerDelegate { [weak self] url in
          guard let self = self else { return }
          self.activePickerDelegate = nil
          guard let url = url else {
            promise.resolve(["ok": false, "cancelled": true])
            return
          }
          let granted = url.startAccessingSecurityScopedResource()
          defer { if granted { url.stopAccessingSecurityScopedResource() } }
          do {
            let bookmark = try url.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
            let id = UUID().uuidString.lowercased()
            let name = url.lastPathComponent.isEmpty ? "Folder" : url.lastPathComponent
            var all = self.loadFolders()
            all.append(StoredFolder(id: id, name: name, bookmarkBase64: bookmark.base64EncodedString()))
            self.saveFolders(all)
            promise.resolve([
              "ok": true,
              "folder": ["id": id, "name": name, "path": url.standardizedFileURL.path],
            ])
          } catch {
            promise.resolve(["ok": false, "error": error.localizedDescription])
          }
        }
        self.activePickerDelegate = delegate
        picker.delegate = delegate
        picker.presentationController?.delegate = delegate
        topVC.present(picker, animated: true)
      }
    }

    AsyncFunction("removeFolder") { (id: String) -> Bool in
      let all = self.loadFolders()
      let next = all.filter { $0.id != id }
      self.saveFolders(next)
      return next.count != all.count
    }

    AsyncFunction("listDir") { (rawPath: String, maxEntries: Int?) -> [String: Any] in
      do {
        return try self.withAuthorizedURL(rawPath) { dir in
          var isDir: ObjCBool = false
          guard FileManager.default.fileExists(atPath: dir.path, isDirectory: &isDir), isDir.boolValue else {
            return ["ok": false, "error": "Directory not found: \(dir.path)", "entries": []]
          }
          let limit = min(max(maxEntries ?? kDefaultMaxEntries, 1), 500)
          let keys: [URLResourceKey] = [.isDirectoryKey, .fileSizeKey, .contentModificationDateKey]
          let items = try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles])
          let sorted = items.sorted { a, b in
            let ad = (try? a.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
            let bd = (try? b.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
            if ad != bd { return ad && !bd }
            return a.lastPathComponent.lowercased() < b.lastPathComponent.lowercased()
          }
          let entries: [[String: Any]] = sorted.prefix(limit).map { item in
            let vals = try? item.resourceValues(forKeys: Set(keys))
            let isDirectory = vals?.isDirectory ?? false
            let size = isDirectory ? 0 : (vals?.fileSize ?? 0)
            let mtime = Int64(((vals?.contentModificationDate?.timeIntervalSince1970) ?? 0) * 1000)
            return [
              "name": item.lastPathComponent,
              "path": item.path,
              "isDirectory": isDirectory,
              "size": size,
              "modifiedAt": mtime,
            ]
          }
          return [
            "ok": true,
            "path": dir.path,
            "truncated": sorted.count > limit,
            "entries": entries,
          ]
        }
      } catch {
        return ["ok": false, "error": error.localizedDescription, "entries": []]
      }
    }

    AsyncFunction("readFile") { (rawPath: String, maxBytes: Int?) -> [String: Any] in
      do {
        return try self.withAuthorizedURL(rawPath) { file in
          var isDir: ObjCBool = false
          guard FileManager.default.fileExists(atPath: file.path, isDirectory: &isDir) else {
            return ["ok": false, "error": "File not found: \(file.path)"]
          }
          if isDir.boolValue {
            return ["ok": false, "error": "Path is a directory: \(file.path)"]
          }
          let cap = min(max(maxBytes ?? kDefaultMaxReadBytes, 1024), 2 * 1024 * 1024)
          let handle = try FileHandle(forReadingFrom: file)
          defer { try? handle.close() }
          let data = handle.readData(ofLength: cap)
          let attrs = try? FileManager.default.attributesOfItem(atPath: file.path)
          let total = (attrs?[.size] as? NSNumber)?.intValue ?? data.count
          if self.isBinary(data) {
            return ["ok": false, "error": "Binary file cannot be read as text (\(total) bytes)"]
          }
          let text = String(data: data, encoding: .utf8) ?? String(decoding: data, as: UTF8.self)
          return [
            "ok": true,
            "path": file.path,
            "content": text,
            "size": total,
            "truncated": total > cap,
          ]
        }
      } catch {
        return ["ok": false, "error": error.localizedDescription]
      }
    }

    AsyncFunction("writeFile") { (rawPath: String, content: String) -> [String: Any] in
      do {
        return try self.withAuthorizedURL(rawPath) { file in
          let parent = file.deletingLastPathComponent()
          try FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true)
          try content.write(to: file, atomically: true, encoding: .utf8)
          let attrs = try? FileManager.default.attributesOfItem(atPath: file.path)
          let size = (attrs?[.size] as? NSNumber)?.intValue ?? content.utf8.count
          return ["ok": true, "path": file.path, "size": size]
        }
      } catch {
        return ["ok": false, "error": error.localizedDescription]
      }
    }

    AsyncFunction("deleteFile") { (rawPath: String) -> [String: Any] in
      do {
        return try self.withAuthorizedURL(rawPath) { file in
          try FileManager.default.removeItem(at: file)
          return ["ok": true, "path": file.path]
        }
      } catch {
        return ["ok": false, "error": error.localizedDescription]
      }
    }

    AsyncFunction("mkdir") { (rawPath: String) -> [String: Any] in
      do {
        return try self.withAuthorizedURL(rawPath) { dir in
          try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
          return ["ok": true, "path": dir.path]
        }
      } catch {
        return ["ok": false, "error": error.localizedDescription]
      }
    }

    AsyncFunction("saveImageToPhotos") { (base64Data: String, mimeType: String?, fileName: String?, promise: Promise) in
      guard let data = Data(base64Encoded: base64Data, options: .ignoreUnknownCharacters), !data.isEmpty else {
        promise.resolve(["ok": false, "error": "Invalid image data"])
        return
      }
      PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
        guard status == .authorized || status == .limited else {
          promise.resolve(["ok": false, "denied": true, "error": "Photo library access denied"])
          return
        }
        PHPhotoLibrary.shared().performChanges({
          let request = PHAssetCreationRequest.forAsset()
          let options = PHAssetResourceCreationOptions()
          if let name = fileName, !name.isEmpty {
            options.originalFilename = name
          }
          if let mime = mimeType, let uti = UTType(mimeType: mime)?.identifier {
            options.uniformTypeIdentifier = uti
          }
          request.addResource(with: .photo, data: data, options: options)
        }) { success, error in
          if success {
            promise.resolve(["ok": true])
          } else {
            promise.resolve(["ok": false, "error": error?.localizedDescription ?? "Failed to save image"])
          }
        }
      }
    }

    AsyncFunction("pickAttachment") { (kind: String?, promise: Promise) in
      DispatchQueue.main.async {
        guard let root = self.topViewController() else {
          promise.resolve(["ok": false, "error": "No active view controller"])
          return
        }
        self.activePickerDelegate?.cancel()
        self.activePickerDelegate = nil
        self.activePhotoPickerDelegate?.cancel()
        self.activePhotoPickerDelegate = nil

        if kind == "image" {
          var config = PHPickerConfiguration()
          config.selectionLimit = 1
          config.filter = .images
          config.preferredAssetRepresentationMode = .compatible
          let picker = PHPickerViewController(configuration: config)
          let delegate = PhotoPickerDelegate { [weak self] result in
            guard let self = self else { return }
            self.activePhotoPickerDelegate = nil
            guard let result = result else {
              promise.resolve(["ok": false, "cancelled": true])
              return
            }
            self.loadPickedPhoto(result, promise: promise)
          }
          self.activePhotoPickerDelegate = delegate
          picker.delegate = delegate
          picker.presentationController?.delegate = delegate
          root.present(picker, animated: true)
          return
        }

        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: true)
        picker.allowsMultipleSelection = false
        let delegate = FolderPickerDelegate { [weak self] url in
          guard let self = self else { return }
          self.activePickerDelegate = nil
          guard let url = url else {
            promise.resolve(["ok": false, "cancelled": true])
            return
          }
          do {
            let data = try Data(contentsOf: url)
            if data.count > kMaxAttachmentBytes {
              promise.resolve(["ok": false, "error": "File exceeds 12 MB limit"])
              return
            }
            let uti = UTType(filenameExtension: url.pathExtension)
            let rawMime = uti?.preferredMIMEType ?? "application/octet-stream"
            let isImage = rawMime.lowercased().hasPrefix("image/")
            if isImage {
              self.resolvePickedImageData(
                rawData: data,
                rawMime: rawMime,
                suggestedName: url.lastPathComponent,
                fallbackURL: url,
                promise: promise
              )
              return
            }
            var result: [String: Any] = [
              "ok": true,
              "kind": "file",
              "name": url.lastPathComponent,
              "mimeType": rawMime,
              "size": data.count,
              "base64": data.base64EncodedString(),
            ]
            if data.count <= kMaxTextAttachmentBytes && !self.isBinary(data),
               let text = String(data: data, encoding: .utf8) {
              result["textContent"] = text
            }
            promise.resolve(result)
          } catch {
            promise.resolve(["ok": false, "error": error.localizedDescription])
          }
        }
        self.activePickerDelegate = delegate
        picker.delegate = delegate
        picker.presentationController?.delegate = delegate
        root.present(picker, animated: true)
      }
    }
  }
}
