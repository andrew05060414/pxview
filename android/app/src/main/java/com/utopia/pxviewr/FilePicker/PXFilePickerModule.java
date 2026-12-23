package com.utopia.pxviewr.FilePicker;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class PXFilePickerModule extends ReactContextBaseJavaModule implements ActivityEventListener {

  public static final String NAME = "PXFilePicker";
  private static final int PICK_JSON_REQUEST_CODE = 51091;
  private static final int SAVE_TEXT_REQUEST_CODE = 51092;
  private static final int MAX_BACKUP_BYTES = 20 * 1024 * 1024;
  private static final String BACKUP_FILE_NAME = "backup.json";

  private Promise pendingPromise;
  private int pendingRequestCode = -1;
  private String pendingWriteContent;
  private String pendingFileName;

  public PXFilePickerModule(ReactApplicationContext reactContext) {
    super(reactContext);
    reactContext.addActivityEventListener(this);
  }

  @Override
  public String getName() {
    return NAME;
  }

  private void clearPending() {
    pendingPromise = null;
    pendingRequestCode = -1;
    pendingWriteContent = null;
    pendingFileName = null;
  }

  @ReactMethod
  public void pickJsonFile(Promise promise) {
    Activity activity = getCurrentActivity();
    if (activity == null) {
      promise.reject("E_NO_ACTIVITY", "Current activity is unavailable");
      return;
    }
    if (pendingPromise != null) {
      promise.reject("E_PICKER_BUSY", "File picker is already open");
      return;
    }

    pendingPromise = promise;
    pendingRequestCode = PICK_JSON_REQUEST_CODE;
    try {
      Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
      intent.addCategory(Intent.CATEGORY_OPENABLE);
      intent.setType("*/*");
      intent.putExtra(
          Intent.EXTRA_MIME_TYPES,
          new String[] {"application/json", "text/plain", "application/octet-stream"});
      activity.startActivityForResult(intent, PICK_JSON_REQUEST_CODE);
    } catch (Exception e) {
      Promise toReject = pendingPromise;
      clearPending();
      if (toReject != null) {
        toReject.reject("E_PICKER_LAUNCH_FAILED", e.getMessage(), e);
      }
    }
  }

  @ReactMethod
  public void saveTextFile(String fileName, String content, String mimeType, Promise promise) {
    Activity activity = getCurrentActivity();
    if (activity == null) {
      promise.reject("E_NO_ACTIVITY", "Current activity is unavailable");
      return;
    }
    if (pendingPromise != null) {
      promise.reject("E_PICKER_BUSY", "File picker is already open");
      return;
    }
    if (content == null) {
      promise.reject("E_INVALID_CONTENT", "Content to save is required");
      return;
    }

    String safeFileName =
        (fileName == null || fileName.trim().isEmpty()) ? "export.txt" : fileName.trim();
    String safeMimeType =
        (mimeType == null || mimeType.trim().isEmpty())
            ? "application/octet-stream"
            : mimeType.trim();
    if (BACKUP_FILE_NAME.equalsIgnoreCase(safeFileName)
        && content.getBytes(StandardCharsets.UTF_8).length > MAX_BACKUP_BYTES) {
      promise.reject("E_FILE_TOO_LARGE", "Backup file exceeds size limit");
      return;
    }

    pendingPromise = promise;
    pendingRequestCode = SAVE_TEXT_REQUEST_CODE;
    pendingWriteContent = content;
    pendingFileName = safeFileName;

    try {
      Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
      intent.addCategory(Intent.CATEGORY_OPENABLE);
      intent.setType(safeMimeType);
      intent.putExtra(Intent.EXTRA_TITLE, safeFileName);
      activity.startActivityForResult(intent, SAVE_TEXT_REQUEST_CODE);
    } catch (Exception e) {
      Promise toReject = pendingPromise;
      clearPending();
      if (toReject != null) {
        toReject.reject("E_PICKER_LAUNCH_FAILED", e.getMessage(), e);
      }
    }
  }

  @Override
  public void onActivityResult(Activity activity, int requestCode, int resultCode, Intent data) {
    if (requestCode != pendingRequestCode) {
      return;
    }
    Promise promise = pendingPromise;
    String contentToWrite = pendingWriteContent;
    String fileName = pendingFileName;
    clearPending();
    if (promise == null) {
      return;
    }

    if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null) {
      promise.resolve(null);
      return;
    }

    Uri uri = data.getData();
    if (requestCode == SAVE_TEXT_REQUEST_CODE) {
      try (OutputStream out =
          getReactApplicationContext().getContentResolver().openOutputStream(uri, "wt")) {
        if (out == null) {
          promise.reject("E_WRITE_FAILED", "Unable to open destination file");
          return;
        }
        out.write(contentToWrite.getBytes(StandardCharsets.UTF_8));
        out.flush();
      } catch (IOException | SecurityException e) {
        promise.reject("E_WRITE_FAILED", e.getMessage(), e);
        return;
      }
      WritableMap result = Arguments.createMap();
      result.putString("uri", uri.toString());
      result.putString("fileName", fileName);
      promise.resolve(result);
      return;
    }

    try (InputStream in = getReactApplicationContext().getContentResolver().openInputStream(uri)) {
      if (in == null) {
        promise.reject("E_READ_FAILED", "Unable to open selected file");
        return;
      }
      ByteArrayOutputStream buffer = new ByteArrayOutputStream();
      byte[] chunk = new byte[8192];
      int total = 0;
      int read;
      while ((read = in.read(chunk)) != -1) {
        total += read;
        if (total > MAX_BACKUP_BYTES) {
          promise.reject("E_FILE_TOO_LARGE", "Selected backup file exceeds size limit");
          return;
        }
        buffer.write(chunk, 0, read);
      }
      String content = new String(buffer.toByteArray(), StandardCharsets.UTF_8);
      WritableMap result = Arguments.createMap();
      result.putString("uri", uri.toString());
      result.putString("content", content);
      promise.resolve(result);
    } catch (IOException | SecurityException e) {
      promise.reject("E_READ_FAILED", e.getMessage(), e);
    }
  }

  @Override
  public void onNewIntent(Intent intent) {
    // No-op
  }
}
