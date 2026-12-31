package com.utopia.pxviewr

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.utopia.pxviewr.AppUpdater.AppUpdaterPackage
import com.utopia.pxviewr.EventTransport.EventTransportPackage
import com.utopia.pxviewr.FilePicker.PXFilePickerPackage
import com.utopia.pxviewr.Fresco.PXFrescoPackage
import com.utopia.pxviewr.SystemBars.SystemBarsPackage

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          add(SystemBarsPackage())
          add(PXFilePickerPackage())
          add(PXFrescoPackage())
          add(EventTransportPackage())
          add(AppUpdaterPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    loadReactNative(this)
  }
}
