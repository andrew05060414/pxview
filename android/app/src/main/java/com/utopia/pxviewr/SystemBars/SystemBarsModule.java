package com.utopia.pxviewr.SystemBars;

import android.app.Activity;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.Window;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;

public class SystemBarsModule extends ReactContextBaseJavaModule {

  public static final String NAME = "SystemBars";
  private static final int LIGHT_STATUS_BAR_SCRIM = Color.rgb(33, 123, 178);
  private static final int DARK_STATUS_BAR_SCRIM = Color.parseColor("#1a1a1a");
  private static final int LIGHT_PAGE = Color.rgb(246, 246, 246);
  private static final int DARK_PAGE = Color.rgb(18, 18, 18);
  // Before Android 8 the buttons of a light navigation bar cannot be dark.
  private static final int OLD_NAVIGATION_BAR_SCRIM = Color.argb(102, 0, 0, 0);

  public SystemBarsModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return NAME;
  }

  @SuppressWarnings("deprecation")
  public static void applyTransparentNavigationBar(Activity activity, boolean isDark) {
    if (activity == null) {
      return;
    }
    Window window = activity.getWindow();
    if (window == null) {
      return;
    }

    WindowCompat.setDecorFitsSystemWindows(window, false);

    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
      window.setNavigationBarColor(
          isDark || Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
              ? Color.TRANSPARENT
              : OLD_NAVIGATION_BAR_SCRIM);
      window.setStatusBarColor(Color.TRANSPARENT);
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      window.setNavigationBarContrastEnforced(false);
    }

    View decorView = window.getDecorView();
    if (decorView != null) {
      WindowInsetsControllerCompat controller =
          WindowCompat.getInsetsController(window, decorView);
      if (controller != null) {
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(!isDark);
      }
    }

    final View contentView = activity.findViewById(android.R.id.content);
    if (contentView != null) {
      // The colour of the status bar is behind it only. Below, the page has not
      // been laid out yet, or the keyboard is still sliding in.
      final int scrim = isDark ? DARK_STATUS_BAR_SCRIM : LIGHT_STATUS_BAR_SCRIM;
      final int page = isDark ? DARK_PAGE : LIGHT_PAGE;
      contentView.setBackground(
          new ColorDrawable(page) {
            private final Paint paint = new Paint();

            @Override
            public void draw(Canvas canvas) {
              super.draw(canvas);
              paint.setColor(scrim);
              canvas.drawRect(
                  0, 0, getBounds().width(), contentView.getPaddingTop(), paint);
            }
          });
      ViewCompat.setOnApplyWindowInsetsListener(
          contentView,
          (v, insets) -> {
            Insets topBars =
                insets.getInsets(
                    WindowInsetsCompat.Type.statusBars()
                        | WindowInsetsCompat.Type.displayCutout());
            // adjustResize no longer resizes a window that draws behind the system
            // bars, so the room for the keyboard has to be made here. It is 0 while
            // the keyboard is hidden: content runs under the navigation bar.
            int keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            if (v.getPaddingTop() != topBars.top || v.getPaddingBottom() != keyboard) {
              v.setPadding(v.getPaddingLeft(), topBars.top, v.getPaddingRight(), keyboard);
              v.invalidate();
            }
            return insets;
          });
      ViewCompat.requestApplyInsets(contentView);
    }
  }

  @ReactMethod
  public void setNavigationBarTheme(final boolean isDark) {
    final Activity activity = getCurrentActivity();
    if (activity == null) {
      return;
    }
    activity.runOnUiThread(() -> applyTransparentNavigationBar(activity, isDark));
  }

  @ReactMethod
  public void getNavigationBarInsetBottom(final Promise promise) {
    final Activity activity = getCurrentActivity();
    if (activity == null) {
      promise.resolve(0);
      return;
    }
    activity.runOnUiThread(
        () -> {
          int insetPx = 0;
          Window window = activity.getWindow();
          View decorView = window != null ? window.getDecorView() : null;
          if (decorView != null) {
            WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(decorView);
            if (insets != null) {
              insetPx = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom;
            }
          }
          DisplayMetrics metrics = activity.getResources().getDisplayMetrics();
          float density = metrics != null && metrics.density > 0 ? metrics.density : 1f;
          promise.resolve(insetPx / density);
        });
  }
}
