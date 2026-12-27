package com.cycleyourway.app;

import com.capacitorjs.plugins.splashscreen.SplashScreenPlugin;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginHandle;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Hides the system splash on the UI thread. SplashScreen.hide() called from JavaScript runs on
 * a background thread and removes a draw listener while the UI thread may be reading the same
 * list, which sometimes crashed the app at start (IndexOutOfBoundsException in dispatchOnPreDraw).
 */
@CapacitorPlugin(name = "StartScreen")
public class StartScreenPlugin extends Plugin {

    @PluginMethod
    public void hide(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            PluginHandle splash = getBridge().getPlugin("SplashScreen");
            if (splash == null) {
                call.reject("SplashScreen is not available");
                return;
            }
            ((SplashScreenPlugin) splash.getInstance()).hide(call);
        });
    }
}
