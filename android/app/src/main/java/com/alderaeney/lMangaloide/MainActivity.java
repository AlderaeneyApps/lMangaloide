package com.alderaeney.lMangaloide;

import android.app.ActivityManager;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

public class MainActivity extends BridgeActivity {

    private View privacyCover;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppLockPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // The recent apps screen shows this colour instead of a screenshot.
            setRecentsScreenshotEnabled(false);
            setTaskDescription(
                new ActivityManager.TaskDescription.Builder().setBackgroundColor(getColor(R.color.privacy_screen)).build()
            );
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        uncover();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        cover();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            // Older versions can't turn off just the recent apps screenshot. Only set
            // while paused, so screenshots still work when reading.
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
    }

    // Opening recent apps shows the live window, which loses focus but isn't paused
    // until another app is chosen. In split screen the other app having focus is
    // normal, so the comic stays visible there.
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            uncover();
            AppLockPlugin appLock = appLock();
            if (appLock != null) {
                appLock.notifyReturn();
            }
        } else if (!isInMultiWindowMode()) {
            cover();
        }
    }

    private void cover() {
        if (privacyCover == null) {
            privacyCover = new View(this);
            privacyCover.setBackgroundColor(getColor(R.color.privacy_screen));
            addContentView(
                privacyCover,
                new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            );
        }
        privacyCover.setVisibility(View.VISIBLE);
        AppLockPlugin appLock = appLock();
        if (appLock != null) {
            appLock.notifyLeave();
        }
    }

    private AppLockPlugin appLock() {
        PluginHandle handle = getBridge() == null ? null : getBridge().getPlugin("AppLock");
        return handle == null ? null : (AppLockPlugin) handle.getInstance();
    }

    private void uncover() {
        if (privacyCover != null) {
            privacyCover.setVisibility(View.GONE);
        }
    }
}
