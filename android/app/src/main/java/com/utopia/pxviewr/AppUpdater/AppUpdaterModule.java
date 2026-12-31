package com.utopia.pxviewr.AppUpdater;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class AppUpdaterModule extends ReactContextBaseJavaModule {

  public static final String NAME = "PXAppUpdater";
  private static final String UPDATES_SUBDIR = "updates";
  private static final String APK_MIME_TYPE = "application/vnd.android.package-archive";

  private final ExecutorService executor = Executors.newSingleThreadExecutor();

  public AppUpdaterModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return NAME;
  }

  @Override
  public void invalidate() {
    executor.shutdownNow();
    super.invalidate();
  }

  private File getUpdatesDirFile() {
    return new File(getReactApplicationContext().getCacheDir(), UPDATES_SUBDIR);
  }

  private File resolveSafeUpdateFile(String filePath) throws IOException {
    if (filePath == null || filePath.trim().isEmpty()) {
      return null;
    }
    File updatesDir = getUpdatesDirFile().getCanonicalFile();
    File target = new File(filePath).getCanonicalFile();
    String dirPrefix = updatesDir.getPath();
    if (!dirPrefix.endsWith(File.separator)) {
      dirPrefix = dirPrefix + File.separator;
    }
    if (!target.getPath().startsWith(dirPrefix)) {
      return null;
    }
    return target;
  }

  private boolean canInstallPackages() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      return getReactApplicationContext().getPackageManager().canRequestPackageInstalls();
    }
    return true;
  }

  private static String normalizeSha256(String raw) {
    if (raw == null) {
      return "";
    }
    String trimmed = raw.trim().toLowerCase(Locale.US);
    if (trimmed.startsWith("sha256:")) {
      trimmed = trimmed.substring("sha256:".length()).trim();
    }
    return trimmed;
  }

  private static boolean isValidSha256Hex(String value) {
    if (value.length() != 64) {
      return false;
    }
    for (int i = 0; i < value.length(); i++) {
      char c = value.charAt(i);
      boolean isHex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f');
      if (!isHex) {
        return false;
      }
    }
    return true;
  }

  private static String bytesToHex(byte[] bytes) {
    char[] hex = "0123456789abcdef".toCharArray();
    char[] out = new char[bytes.length * 2];
    for (int i = 0; i < bytes.length; i++) {
      int v = bytes[i] & 0xFF;
      out[i * 2] = hex[v >>> 4];
      out[i * 2 + 1] = hex[v & 0x0F];
    }
    return new String(out);
  }

  private static String sha256OfBytes(byte[] bytes) throws NoSuchAlgorithmException {
    MessageDigest digest = MessageDigest.getInstance("SHA-256");
    return bytesToHex(digest.digest(bytes));
  }

  private static String sha256OfFile(File file) throws IOException, NoSuchAlgorithmException {
    MessageDigest digest = MessageDigest.getInstance("SHA-256");
    try (FileInputStream in = new FileInputStream(file)) {
      byte[] buffer = new byte[64 * 1024];
      int read;
      while ((read = in.read(buffer)) != -1) {
        digest.update(buffer, 0, read);
      }
    }
    return bytesToHex(digest.digest());
  }

  @SuppressWarnings("deprecation")
  private static long getPackageVersionCode(PackageInfo info) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      return info.getLongVersionCode();
    }
    return info.versionCode;
  }

  private static void addSignatureDigests(Set<String> out, Signature[] signatures)
      throws NoSuchAlgorithmException {
    if (signatures == null) {
      return;
    }
    for (Signature signature : signatures) {
      if (signature != null) {
        out.add(sha256OfBytes(signature.toByteArray()));
      }
    }
  }

  @SuppressWarnings("deprecation")
  private static boolean isSignatureCompatible(PackageInfo installedInfo, PackageInfo archiveInfo)
      throws NoSuchAlgorithmException {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      SigningInfo installedSigning = installedInfo.signingInfo;
      SigningInfo archiveSigning = archiveInfo.signingInfo;
      if (installedSigning == null || archiveSigning == null) {
        return false;
      }
      Set<String> installedActive = new HashSet<>();
      addSignatureDigests(installedActive, installedSigning.getApkContentsSigners());
      if (installedActive.isEmpty()) {
        return false;
      }
      // Match both same-key upgrades and APK Signature Scheme v3 key-rotation lineages
      // whose history anchors back to the currently installed signer.
      Set<String> archiveCandidates = new HashSet<>();
      addSignatureDigests(archiveCandidates, archiveSigning.getSigningCertificateHistory());
      addSignatureDigests(archiveCandidates, archiveSigning.getApkContentsSigners());
      for (String active : installedActive) {
        if (archiveCandidates.contains(active)) {
          return true;
        }
      }
      return false;
    }

    Set<String> installedSet = new HashSet<>();
    Set<String> archiveSet = new HashSet<>();
    addSignatureDigests(installedSet, installedInfo.signatures);
    addSignatureDigests(archiveSet, archiveInfo.signatures);
    return !installedSet.isEmpty() && installedSet.equals(archiveSet);
  }

  @ReactMethod
  public void getUpdatesDir(Promise promise) {
    try {
      File dir = getUpdatesDirFile();
      if (!dir.exists() && !dir.mkdirs()) {
        promise.reject("E_DIR_CREATE_FAILED", "Unable to create updates cache directory");
        return;
      }
      promise.resolve(dir.getCanonicalPath());
    } catch (IOException | SecurityException e) {
      promise.reject("E_DIR_CREATE_FAILED", e.getMessage(), e);
    }
  }

  @ReactMethod
  public void cleanupOldApks(String keepFileName, Promise promise) {
    executor.execute(
        () -> {
          int deleted = 0;
          try {
            File dir = getUpdatesDirFile();
            if (!dir.exists()) {
              promise.resolve(0);
              return;
            }
            File[] files = dir.listFiles();
            if (files != null) {
              for (File file : files) {
                if (file == null || !file.isFile()) {
                  continue;
                }
                if (keepFileName != null && !keepFileName.isEmpty() && keepFileName.equals(file.getName())) {
                  continue;
                }
                if (file.delete()) {
                  deleted++;
                }
              }
            }
            promise.resolve(deleted);
          } catch (SecurityException e) {
            promise.resolve(deleted);
          }
        });
  }

  @ReactMethod
  public void canRequestPackageInstalls(Promise promise) {
    try {
      promise.resolve(canInstallPackages());
    } catch (SecurityException e) {
      promise.reject("E_PERMISSION_CHECK_FAILED", e.getMessage(), e);
    }
  }

  @ReactMethod
  public void openUnknownSourcesSettings(Promise promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      promise.resolve(true);
      return;
    }
    Context context = getReactApplicationContext();
    Uri packageUri = Uri.parse("package:" + context.getPackageName());
    try {
      Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, packageUri);
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      context.startActivity(intent);
      promise.resolve(true);
    } catch (ActivityNotFoundException e) {
      try {
        Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri);
        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(fallback);
        promise.resolve(true);
      } catch (Exception fallbackError) {
        promise.reject("E_OPEN_SETTINGS_FAILED", fallbackError.getMessage(), fallbackError);
      }
    } catch (Exception e) {
      promise.reject("E_OPEN_SETTINGS_FAILED", e.getMessage(), e);
    }
  }

  @ReactMethod
  @SuppressWarnings("deprecation")
  public void verifyApk(String filePath, String expectedSha256, Promise promise) {
    executor.execute(
        () -> {
          try {
            File apkFile = resolveSafeUpdateFile(filePath);
            if (apkFile == null || !apkFile.getName().toLowerCase(Locale.US).endsWith(".apk")) {
              promise.reject("E_INVALID_PATH", "APK path must stay inside cache updates directory");
              return;
            }
            if (!apkFile.isFile() || apkFile.length() <= 0L) {
              promise.reject("E_FILE_EMPTY", "Downloaded APK file is missing or empty");
              return;
            }

            String normalizedExpected = normalizeSha256(expectedSha256);
            if (!normalizedExpected.isEmpty() && !isValidSha256Hex(normalizedExpected)) {
              promise.reject("E_INVALID_SHA256", "Expected SHA-256 digest is malformed");
              return;
            }

            String actualSha256 = sha256OfFile(apkFile);
            if (!normalizedExpected.isEmpty() && !normalizedExpected.equals(actualSha256)) {
              promise.reject("E_SHA256_MISMATCH", "Downloaded APK SHA-256 digest does not match");
              return;
            }

            Context context = getReactApplicationContext();
            PackageManager pm = context.getPackageManager();
            int flags =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? PackageManager.GET_SIGNING_CERTIFICATES
                    : PackageManager.GET_SIGNATURES;

            PackageInfo archiveInfo = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), flags);
            if (archiveInfo == null || archiveInfo.packageName == null) {
              promise.reject("E_INVALID_APK", "Downloaded file is not a valid APK archive");
              return;
            }

            String currentPackage = context.getPackageName();
            if (!currentPackage.equals(archiveInfo.packageName)) {
              promise.reject(
                  "E_PACKAGE_MISMATCH",
                  "APK package name (" + archiveInfo.packageName + ") does not match " + currentPackage);
              return;
            }

            PackageInfo installedInfo = pm.getPackageInfo(currentPackage, flags);
            long currentVersionCode = getPackageVersionCode(installedInfo);
            long archiveVersionCode = getPackageVersionCode(archiveInfo);
            if (archiveVersionCode < currentVersionCode) {
              promise.reject(
                  "E_DOWNGRADE",
                  "APK versionCode " + archiveVersionCode + " is lower than installed " + currentVersionCode);
              return;
            }

            if (!isSignatureCompatible(installedInfo, archiveInfo)) {
              promise.reject(
                  "E_SIGNATURE_MISMATCH",
                  "APK signing certificate does not match installed app or rotation lineage");
              return;
            }

            WritableMap result = Arguments.createMap();
            result.putBoolean("valid", true);
            result.putString("packageName", archiveInfo.packageName);
            result.putString("versionName", archiveInfo.versionName == null ? "" : archiveInfo.versionName);
            result.putDouble("versionCode", (double) archiveVersionCode);
            result.putDouble("sizeBytes", (double) apkFile.length());
            result.putString("sha256", actualSha256);
            promise.resolve(result);
          } catch (IOException e) {
            promise.reject("E_IO_ERROR", e.getMessage(), e);
          } catch (PackageManager.NameNotFoundException | NoSuchAlgorithmException e) {
            promise.reject("E_VERIFY_FAILED", e.getMessage(), e);
          } catch (SecurityException e) {
            promise.reject("E_VERIFY_FAILED", e.getMessage(), e);
          }
        });
  }

  @ReactMethod
  public void installApk(String filePath, Promise promise) {
    try {
      if (!canInstallPackages()) {
        promise.reject("E_INSTALL_PERMISSION_REQUIRED", "Install unknown apps permission is required");
        return;
      }
      File apkFile = resolveSafeUpdateFile(filePath);
      if (apkFile == null || !apkFile.getName().toLowerCase(Locale.US).endsWith(".apk")) {
        promise.reject("E_INVALID_PATH", "APK path must stay inside cache updates directory");
        return;
      }
      if (!apkFile.isFile() || apkFile.length() <= 0L) {
        promise.reject("E_FILE_EMPTY", "Downloaded APK file is missing or empty");
        return;
      }

      Context context = getReactApplicationContext();
      String authority = context.getPackageName() + ".updater.fileprovider";
      Uri apkUri = FileProvider.getUriForFile(context, authority, apkFile);

      Intent intent = new Intent(Intent.ACTION_VIEW);
      intent.setDataAndType(apkUri, APK_MIME_TYPE);
      intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
      intent.setClipData(ClipData.newRawUri("", apkUri));
      context.startActivity(intent);
      promise.resolve(true);
    } catch (Exception e) {
      promise.reject("E_INSTALL_LAUNCH_FAILED", e.getMessage(), e);
    }
  }
}
