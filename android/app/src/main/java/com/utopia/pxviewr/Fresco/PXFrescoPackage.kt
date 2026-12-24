package com.utopia.pxviewr.Fresco

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import com.facebook.imagepipeline.core.ImagePipelineConfig
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.modules.fresco.FrescoModule

/**
 * Sets up Fresco like React Native does, but shrinks images to 4096 px instead of 2048 px, so that
 * originals stay sharp in the viewer. A bitmap then takes up to 64 MB; Android refuses to draw more
 * than 100 MB, and older GPUs more than 4096 px.
 *
 * This is a package because the default setup needs a ReactContext, which does not exist yet when
 * the config for PackageList is created.
 */
class PXFrescoPackage : BaseReactPackage() {

  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == FrescoModule.NAME) {
      FrescoModule(reactContext, true, createConfig(reactContext))
    } else {
      null
    }

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider = ReactModuleInfoProvider {
    mapOf(
      FrescoModule.NAME to
        ReactModuleInfo(
          name = FrescoModule.NAME,
          className = FrescoModule::class.java.name,
          canOverrideExistingModule = true, // the one of MainReactPackage
          needsEagerInit = true,
          isCxxModule = false,
          isTurboModule = true,
        )
    )
  }

  /** Null stands for the default config. */
  private fun createConfig(context: ReactApplicationContext): ImagePipelineConfig? {
    val activityManager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    // Before Android 8 bitmaps count towards the small heap of the app.
    if (
      FrescoModule.hasBeenInitialized() ||
        activityManager.isLowRamDevice ||
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O
    ) {
      return null
    }
    return FrescoModule.getDefaultConfigBuilder(context)
      .apply { experiment().setMaxBitmapDimension(MAX_BITMAP_DIMENSION) }
      .build()
  }

  private companion object {
    const val MAX_BITMAP_DIMENSION = 4096
  }
}
