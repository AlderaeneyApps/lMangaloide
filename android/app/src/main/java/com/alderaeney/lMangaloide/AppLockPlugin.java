package com.alderaeney.lMangaloide;

import android.app.KeyguardManager;
import android.content.Context;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricManager.Authenticators;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The biometric prompt, and the moments the app is left and returned to. See src/app/native/app-lock.ts. */
@CapacitorPlugin(name = "AppLock")
public class AppLockPlugin extends Plugin {

    // Falls back to the PIN, pattern or password. Unlike BIOMETRIC_STRONG, this
    // pair can be asked for on every Android version the app supports.
    private static final int AUTHENTICATORS = Authenticators.BIOMETRIC_WEAK | Authenticators.DEVICE_CREDENTIAL;

    @PluginMethod
    public void checkBiometrics(PluginCall call) {
        int status = BiometricManager.from(getContext()).canAuthenticate(Authenticators.BIOMETRIC_WEAK);
        JSObject result = new JSObject();
        result.put("available", status == BiometricManager.BIOMETRIC_SUCCESS);
        call.resolve(result);
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        KeyguardManager keyguard = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        if (!keyguard.isDeviceSecure()) {
            call.reject("The device has no screen lock", "NOT_SECURED");
            return;
        }
        getActivity().runOnUiThread(() -> showPrompt(call));
    }

    void notifyLeave() {
        notifyListeners("leave", new JSObject());
    }

    void notifyReturn() {
        notifyListeners("return", new JSObject());
    }

    private void showPrompt(PluginCall call) {
        // The prompt would never answer if the app is no longer in front.
        if (getActivity().getSupportFragmentManager().isStateSaved()) {
            call.reject("The app is not in front", "FAILED");
            return;
        }
        BiometricPrompt prompt = new BiometricPrompt(
            getActivity(),
            ContextCompat.getMainExecutor(getContext()),
            new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                    call.resolve();
                }

                // The prompt closed. (A finger that isn't recognised leaves it open, to try again.)
                @Override
                public void onAuthenticationError(int code, @NonNull CharSequence message) {
                    call.reject(message.toString(), "FAILED");
                }
            }
        );
        prompt.authenticate(
            new BiometricPrompt.PromptInfo.Builder()
                .setTitle(call.getString("reason", "lMangaloide"))
                .setAllowedAuthenticators(AUTHENTICATORS)
                .setConfirmationRequired(false)
                .build()
        );
    }
}
